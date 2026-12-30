// Cola de exportación contra un Postgres real y con el rol de la app: encolar, procesar, reintentar y rescatar.
import { randomUUID } from "node:crypto";
import { strFromU8, unzipSync } from "fflate";
import postgres, { type TransactionSql } from "postgres";
import { afterAll, afterEach, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { createEntityService } from "../entities/service";
import { addProjectEntity } from "../entities/test-fixtures";
import { createManuscriptService } from "../manuscript/service";
import { createPreferencesService } from "../preferences/service";
import { doc, mention, p } from "./fixtures";
import { createExportProcessor, type ProcessorDeps } from "./processor";
import type { ExportOptions } from "./repository";
import { createExportService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const manuscript = createManuscriptService({ sql });
const entities = createEntityService({ sql });
const service = createExportService({ sql });
const processor = (o: Omit<ProcessorDeps, "sql"> = {}) => createExportProcessor({ sql, ...o });
const fakeFile = async () => Buffer.from("archivo");

const PDF: ExportOptions = { format: "pdf", locale: "es", includeAuthor: false };
const DOCX: ExportOptions = { ...PDF, format: "docx" };

// La cola es de todas las cuentas: cada prueba parte de una vacía.
beforeEach(() => owner`DELETE FROM sunwriter.export_jobs`);
afterEach(() => vi.restoreAllMocks());

async function createUser(name = "Autora"): Promise<string> {
  const [u] = await owner<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`export-${randomUUID()}@example.com`}, ${name}, '!') RETURNING id`;
  return u.id;
}

async function createBook(userId: string, title = "Novela") {
  const { id } = await manuscript.createProject(userId, title);
  return id;
}

async function setup() {
  const userId = await createUser();
  return { userId, projectId: await createBook(userId) };
}

async function addScene(userId: string, chapterId: string, ...content: Parameters<typeof doc>) {
  const scene = await manuscript.createScene(userId, chapterId, "Título de escena");
  await manuscript.saveContent(userId, scene.id, { content: doc(...content), baseVersion: 1 });
  return scene.id;
}

const row = async (id: string) => (await owner<{
  status: string; attempts: number; error_code: string | null; size: number | null; ttl: number | null;
}[]>`
  SELECT status, attempts, error_code, octet_length(file) AS size,
         extract(epoch FROM expires_at - finished_at)::int AS ttl
  FROM sunwriter.export_jobs WHERE id = ${id}`)[0];

/** Como si el proceso que lo tomó hubiera muerto hace `minutes` minutos. */
const abandon = (id: string, minutes: number, attempts = 1) => owner`
  UPDATE sunwriter.export_jobs SET status = 'processing', attempts = ${attempts},
         started_at = now() - make_interval(mins => ${minutes}) WHERE id = ${id}`;

async function docxText(userId: string, exportId: string) {
  const { file } = await service.download(userId, exportId);
  const xml = strFromU8(unzipSync(file)["word/document.xml"]);
  return [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]);
}

describe("encolar", () => {
  it("reutiliza el que está en curso; otras opciones u otro libro crean uno nuevo", async () => {
    const { userId, projectId } = await setup();
    const first = await service.enqueue(userId, projectId, PDF);
    expect(first).toMatchObject({ status: "pending", downloadable: false, error: null, expiresAt: null });
    expect((await service.enqueue(userId, projectId, PDF)).id).toBe(first.id);

    const others = [
      await service.enqueue(userId, projectId, DOCX),
      await service.enqueue(userId, projectId, { ...PDF, locale: "en" }),
      await service.enqueue(userId, projectId, { ...PDF, includeAuthor: true }),
      await service.enqueue(userId, await createBook(userId), PDF),
    ];
    expect(new Set([first.id, ...others.map((j) => j.id)]).size).toBe(5);

    // Procesándose también cuenta como en curso; terminado, se crea otro porque el texto pudo cambiar.
    await abandon(first.id, 0);
    expect((await service.enqueue(userId, projectId, PDF)).id).toBe(first.id);
    await abandon(first.id, 11);
    await processor({ convert: fakeFile }).processJob(first.id, userId);
    expect((await service.enqueue(userId, projectId, PDF)).id).not.toBe(first.id);
  });

  it("dos peticiones simultáneas dan el mismo trabajo y gastan el límite una vez", async () => {
    const { userId, projectId } = await setup();
    const limited = createExportService({ sql, limit: { max: 2, windowSeconds: 86_400 } });
    const jobs = await Promise.all(Array.from({ length: 5 }, () => limited.enqueue(userId, projectId, PDF)));
    expect(new Set(jobs.map((j) => j.id)).size).toBe(1);
    // Quedaba una.
    await expect(limited.enqueue(userId, projectId, DOCX)).resolves.toMatchObject({ format: "docx" });
  });

  it("limita por usuario y día: lo rechazado no deja trabajo y reutilizar sigue permitido", async () => {
    const { userId, projectId } = await setup();
    const limited = createExportService({ sql, limit: { max: 2, windowSeconds: 86_400 } });
    const first = await limited.enqueue(userId, projectId, PDF);
    await limited.enqueue(userId, projectId, DOCX);
    for (let i = 0; i < 2; i++) {
      await expect(limited.enqueue(userId, projectId, { ...PDF, locale: "en" })).rejects.toMatchObject({
        code: "rate_limited", retryAfterSeconds: expect.any(Number),
      });
    }
    expect(await limited.list(userId, projectId)).toHaveLength(2);
    expect((await limited.enqueue(userId, projectId, PDF)).id).toBe(first.id);
    const other = await setup();
    await expect(limited.enqueue(other.userId, other.projectId, PDF)).resolves.toBeDefined();
  });

  it("el límite por defecto es de 20 al día", async () => {
    const { userId } = await setup();
    for (let i = 0; i < 20; i++) await service.enqueue(userId, await createBook(userId), PDF);
    await expect(service.enqueue(userId, await createBook(userId), PDF)).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("un libro ajeno o inexistente no existe", async () => {
    const { projectId } = await setup();
    const other = await createUser();
    await expect(service.enqueue(other, projectId, PDF)).rejects.toMatchObject({ code: "not_found" });
    await expect(service.list(other, projectId)).rejects.toMatchObject({ code: "not_found" });
    await expect(service.enqueue(other, randomUUID(), PDF)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("procesar", () => {
  it("convierte el libro vivo: sin papelera, con el nombre actual de cada ficha y el autor solo si se pide", async () => {
    const userId = await createUser("Autora Ñíguez");
    const projectId = await createBook(userId, "Novela");
    const ana = await addProjectEntity(entities, userId, projectId, "Ana");
    const gone = await addProjectEntity(entities, userId, projectId, "Bruno");
    const one = await manuscript.createChapter(userId, projectId, "Uno");
    await addScene(userId, one.id, p("Llega ", mention(ana.id, "Ana"), " con ", mention(gone.id, "Bruno")));
    await manuscript.deleteScene(userId, await addScene(userId, one.id, p("ESCENA BORRADA")));
    await addScene(userId, one.id, p("Segunda"));
    const two = await manuscript.createChapter(userId, projectId, "BORRADO");
    await addScene(userId, two.id, p("texto del capítulo borrado"));
    await manuscript.deleteChapter(userId, two.id);
    const three = await manuscript.createChapter(userId, projectId, "");
    await addScene(userId, three.id, p("Fin"));
    await owner`UPDATE sunwriter.entities SET name = 'Ana María' WHERE id = ${ana.id}`;
    await owner`DELETE FROM sunwriter.entities WHERE id = ${gone.id}`;

    const plain = await service.enqueue(userId, projectId, DOCX);
    const signed = await service.enqueue(userId, projectId, { ...DOCX, includeAuthor: true });
    expect(await processor().processQueue()).toEqual({ done: 2, retry: 0, failed: 0, skipped: 0, errors: 0 });

    const expected = ["Novela", "1. Uno", "Llega Ana María con Bruno", "* * *", "Segunda", "Capítulo 2", "Fin"];
    expect(await docxText(userId, plain.id)).toEqual(expected);
    expect(await docxText(userId, signed.id)).toEqual(["Novela", "Autora Ñíguez", ...expected.slice(1)]);

    expect(await service.get(userId, plain.id)).toMatchObject({ status: "done", downloadable: true, error: null });
    expect(await row(plain.id)).toMatchObject({ attempts: 1, ttl: 24 * 60 * 60 });
  });

  it("exporta la numeración elegida, saltando los «sin número», y el formato del título", async () => {
    const { userId, projectId } = await setup();
    await manuscript.updateProject(userId, projectId, { chapter_numbering: "roman", title_align: "right" });
    const prologue = await manuscript.createChapter(userId, projectId, "Prólogo");
    await manuscript.updateChapter(userId, prologue.id, { numbered: false });
    const first = await manuscript.createChapter(userId, projectId, "");
    await addScene(userId, prologue.id, p("a"));
    await addScene(userId, first.id, p("b"));
    const { id } = await service.enqueue(userId, projectId, DOCX);
    await processor().processJob(id, userId);

    expect(await docxText(userId, id)).toEqual(["Novela", "Prólogo", "a", "Capítulo I", "b"]);
    const { file } = await service.download(userId, id);
    // Los dos títulos, también el del capítulo creado después de elegirlo.
    expect(strFromU8(unzipSync(file)["word/document.xml"]).match(/<w:jc w:val="right"\/>/g)).toHaveLength(2);
  });

  it("usa el separador que guardó su dueño, no el de otra cuenta", async () => {
    const preferences = createPreferencesService({ sql });
    const mine = await setup();
    const other = await setup();
    await preferences.updatePreferences(mine.userId, { sceneSeparator: "~" });
    const textOf = async ({ userId, projectId }: typeof mine) => {
      const chapter = await manuscript.createChapter(userId, projectId, "Uno");
      await addScene(userId, chapter.id, p("a"));
      await addScene(userId, chapter.id, p("b"));
      const { id } = await service.enqueue(userId, projectId, DOCX);
      await processor().processJob(id, userId);
      return docxText(userId, id);
    };

    expect(await textOf(mine)).toEqual(["Novela", "1. Uno", "a", "~", "b"]);
    expect(await textOf(other)).toEqual(["Novela", "1. Uno", "a", "* * *", "b"]);
  });

  it("con solo espacio deja una línea en blanco entre escenas", async () => {
    const { userId, projectId } = await setup();
    await createPreferencesService({ sql }).updatePreferences(userId, { spaceBetweenScenes: true });
    const chapter = await manuscript.createChapter(userId, projectId, "Uno");
    await addScene(userId, chapter.id, p("a"));
    await addScene(userId, chapter.id, p("b"));
    const { id } = await service.enqueue(userId, projectId, DOCX);
    await processor().processJob(id, userId);

    // La línea en blanco es un párrafo sin texto (puede salir como <w:p/>): se mira párrafo a párrafo.
    const { file } = await service.download(userId, id);
    const paragraphs = strFromU8(unzipSync(file)["word/document.xml"]).split(/<\/w:p>|<w:p\/>/)
      .map((xml) => [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join(""));
    expect(paragraphs.slice(paragraphs.indexOf("a"), paragraphs.indexOf("b") + 1)).toEqual(["a", "", "b"]);
  });

  it("el documento es igual con escenas y sin ellas", async () => {
    const { userId, projectId } = await setup();
    const chapter = await manuscript.createChapter(userId, projectId, "Uno");
    await addScene(userId, chapter.id, p("a"));
    await addScene(userId, chapter.id, p("b"));
    const text = async (without_scenes: boolean) => {
      await manuscript.updateProject(userId, projectId, { without_scenes });
      const { id } = await service.enqueue(userId, projectId, DOCX);
      await processor().processJob(id, userId);
      return docxText(userId, id);
    };

    const withScenes = await text(false);
    expect(withScenes).toContain("a");
    expect(await text(true)).toEqual(withScenes);
    expect(await text(false)).toEqual(withScenes);
  });

  it("lee el libro en un solo momento: lo guardado a mitad de la lectura no entra", async () => {
    const { userId, projectId } = await setup();
    const chapter = await manuscript.createChapter(userId, projectId, "Uno");
    const sceneId = await addScene(userId, chapter.id, p("antes"));
    const { id } = await service.enqueue(userId, projectId, DOCX);

    // Justo después de que el procesador lea los capítulos, y antes de que lea las escenas, se guarda otro texto.
    let saved = false;
    const save = async () => {
      await manuscript.saveContent(userId, sceneId, { content: doc(p("después")), baseVersion: 2 });
      saved = true;
    };
    const spy = (tx: TransactionSql) => new Proxy(tx, {
      apply(target, self, args: unknown[]) {
        const query = Reflect.apply(target as unknown as (...a: unknown[]) => PromiseLike<unknown>, self, args);
        if (!String(args[0]).includes("FROM sunwriter.live_chapters")) return query;
        return (async () => {
          const rows = await query;
          await save();
          return rows;
        })();
      },
    });
    const spied = new Proxy(sql, {
      get(target, prop) {
        if (prop !== "begin") return Reflect.get(target, prop);
        return (...args: unknown[]) => {
          const run = args.pop() as (tx: TransactionSql) => unknown;
          const begin = target.begin as unknown as (...a: unknown[]) => unknown;
          return Reflect.apply(begin, target, [...args, (tx: TransactionSql) => run(spy(tx))]);
        };
      },
    });

    expect(await createExportProcessor({ sql: spied }).processJob(id, userId)).toBe("done");
    expect(saved).toBe(true);
    expect(await docxText(userId, id)).toEqual(["Novela", "1. Uno", "antes"]);
  });

  it("si la conversión falla, reintenta hasta 3 veces y queda failed, sin guardar el mensaje", async () => {
    const { userId, projectId } = await setup();
    const { id } = await service.enqueue(userId, projectId, PDF);
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = processor({ convert: async () => { throw new Error("texto secreto del manuscrito"); } });

    expect(await failing.processJob(id, userId)).toBe("retry");
    expect(await row(id)).toMatchObject({ status: "pending", attempts: 1, error_code: null });
    expect(await failing.processQueue()).toMatchObject({ retry: 1 });
    expect(await failing.processQueue()).toMatchObject({ failed: 1 });
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 3, error_code: "conversion_failed", ttl: 86_400 });
    expect(await failing.processQueue()).toEqual({ done: 0, retry: 0, failed: 0, skipped: 0, errors: 0 });

    expect(await service.get(userId, id)).toMatchObject({ error: { code: "conversion_failed" }, downloadable: false });
    await expect(service.download(userId, id)).rejects.toMatchObject({ code: "export_failed" });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secreto");
  });

  it("un archivo de más de 4 MB falla a la primera", async () => {
    const { userId, projectId } = await setup();
    const big = await service.enqueue(userId, projectId, PDF);
    const fits = await service.enqueue(userId, projectId, DOCX);
    const max = 4 * 1024 * 1024;
    await processor({ convert: async () => Buffer.alloc(max + 1) }).processJob(big.id, userId);
    await processor({ convert: async () => Buffer.alloc(max) }).processJob(fits.id, userId);
    expect(await row(big.id)).toMatchObject({ status: "failed", attempts: 1, error_code: "file_too_large", size: null });
    expect(await row(fits.id)).toMatchObject({ status: "done", size: max });
  });

  it("PDF: un párrafo de 250 000 caracteres pasa; con uno más falla sin reintentos, y en DOCX sale", async () => {
    const limit = 250_000;
    const bookWith = async (length: number) => {
      const { userId, projectId } = await setup();
      const chapter = await manuscript.createChapter(userId, projectId, "Uno");
      await addScene(userId, chapter.id, p("a ".repeat(length).slice(0, length)));
      return { userId, projectId };
    };
    const convert = vi.fn(fakeFile);
    const run = async (userId: string, projectId: string, options: ExportOptions) => {
      const { id } = await service.enqueue(userId, projectId, options);
      const outcome = await processor({ convert }).processJob(id, userId);
      return { id, outcome };
    };

    const fits = await bookWith(limit);
    expect((await run(fits.userId, fits.projectId, PDF)).outcome).toBe("done");

    const over = await bookWith(limit + 1);
    convert.mockClear();
    const failed = await run(over.userId, over.projectId, PDF);
    expect(failed.outcome).toBe("failed");
    expect(convert).not.toHaveBeenCalled();
    expect(await row(failed.id)).toMatchObject({ status: "failed", attempts: 1, error_code: "paragraph_too_large" });
    expect(await processor({ convert }).processQueue()).toMatchObject({ done: 0, retry: 0, failed: 0 });

    // El mismo libro, con el conversor de verdad.
    const word = await service.enqueue(over.userId, over.projectId, DOCX);
    expect(await processor().processJob(word.id, over.userId)).toBe("done");
    expect((await docxText(over.userId, word.id)).join("")).toContain("a ".repeat(1000));
  });

  it.each([["DOCX", DOCX], ["PDF", PDF]])(
    "%s: 100 000 elementos pasan; con uno más falla sin reintentos", async (_name, options) => {
      const run = async (elements: number) => {
        const { userId, projectId } = await setup();
        const chapter = await manuscript.createChapter(userId, projectId, "Uno");
        // El título del capítulo y el párrafo son dos; el resto, saltos de línea.
        await addScene(userId, chapter.id, p(`a${"\n".repeat(elements - 2)}a`));
        const convert = vi.fn(fakeFile);
        const { id } = await service.enqueue(userId, projectId, options);
        return { id, convert, outcome: await processor({ convert }).processJob(id, userId) };
      };

      const fits = await run(100_000);
      expect(fits.outcome).toBe("done");

      const over = await run(100_001);
      expect(over.outcome).toBe("failed");
      expect(over.convert).not.toHaveBeenCalled();
      expect(await row(over.id)).toMatchObject({ status: "failed", attempts: 1, error_code: "too_many_elements" });
      expect(await processor({ convert: over.convert }).processQueue()).toMatchObject({ done: 0, retry: 0, failed: 0 });
    });

  it("dos procesos a la vez no convierten el mismo trabajo", async () => {
    const { userId } = await setup();
    const jobs = [];
    for (let i = 0; i < 6; i++) jobs.push(await service.enqueue(userId, await createBook(userId), PDF));
    const convert = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return Buffer.from("x");
    });
    const [a, b] = await Promise.all([processor({ convert }).processQueue(), processor({ convert }).processQueue()]);
    expect(convert).toHaveBeenCalledTimes(6);
    expect(a.done + b.done).toBe(6);
    for (const job of jobs) expect(await row(job.id)).toMatchObject({ status: "done", attempts: 1 });
  });

  it("SKIP LOCKED: un trabajo que otra transacción tiene bloqueado se salta sin esperar", async () => {
    const { userId, projectId } = await setup();
    const { id } = await service.enqueue(userId, projectId, PDF);
    await owner.begin(async (tx) => {
      await tx`SELECT id FROM sunwriter.export_jobs WHERE id = ${id} FOR UPDATE`;
      expect(await processor({ convert: fakeFile }).processJob(id, userId)).toBe("skipped");
    });
    expect(await row(id)).toMatchObject({ status: "pending", attempts: 0 });
  });

  it("rescata lo atascado más de 10 minutos y no toca lo que se está procesando", async () => {
    const { userId, projectId } = await setup();
    const stuck = await service.enqueue(userId, projectId, PDF);
    const running = await service.enqueue(userId, projectId, DOCX);
    await abandon(stuck.id, 11);
    await abandon(running.id, 9);
    expect(await processor({ convert: fakeFile }).processQueue()).toMatchObject({ done: 1, skipped: 0 });
    expect(await row(stuck.id)).toMatchObject({ status: "done", attempts: 2 });
    expect(await row(running.id)).toMatchObject({ status: "processing", attempts: 1 });
  });

  it("lo atascado que ya gastó los intentos pasa a failed", async () => {
    const { userId, projectId } = await setup();
    const { id } = await service.enqueue(userId, projectId, PDF);
    await abandon(id, 11, 3);
    const convert = vi.fn(fakeFile);
    expect(await processor({ convert }).processQueue()).toMatchObject({ failed: 1 });
    expect(convert).not.toHaveBeenCalled();
    expect(await row(id)).toMatchObject({ status: "failed", attempts: 3, error_code: "interrupted", ttl: 86_400 });
  });

  it("un proceso lento al que le quitaron el trabajo no pisa al otro", async () => {
    const { userId, projectId } = await setup();
    const { id } = await service.enqueue(userId, projectId, PDF);
    let release!: () => void;
    let started!: () => void;
    const waiting = new Promise<void>((resolve) => { release = resolve; });
    const running = new Promise<void>((resolve) => { started = resolve; });
    const slow = processor({
      convert: async () => { started(); await waiting; return Buffer.from("lento, el viejo"); },
    }).processJob(id, userId);
    await running;
    await owner`UPDATE sunwriter.export_jobs SET started_at = now() - interval '11 minutes' WHERE id = ${id}`;
    expect(await processor({ convert: fakeFile }).processJob(id, userId)).toBe("done");
    release();
    expect(await slow).toBe("skipped");
    expect((await service.download(userId, id)).file.toString()).toBe("archivo");
  });

  it("si borran el libro mientras se convierte, no falla ni deja nada", async () => {
    const { userId, projectId } = await setup();
    const { id } = await service.enqueue(userId, projectId, PDF);
    const outcome = await processor({
      convert: async () => {
        await manuscript.deleteProject(userId, projectId);
        return Buffer.from("x");
      },
    }).processJob(id, userId);
    expect(outcome).toBe("skipped");
    expect(await row(id)).toBeUndefined();
  });

  it("no empieza más trabajos cuando se acaba el presupuesto de tiempo", async () => {
    const { userId, projectId } = await setup();
    await service.enqueue(userId, projectId, PDF);
    expect(await processor({ convert: fakeFile, budgetMs: 0 }).processQueue()).toMatchObject({ done: 0 });
  });
});
