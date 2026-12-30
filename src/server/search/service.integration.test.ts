import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { updateEntitySchema } from "../entities/schemas";
import { createEntityService } from "../entities/service";
import { addProjectEntity, addSeriesEntity } from "../entities/test-fixtures";
import type { DocNode } from "../manuscript/content";
import { createManuscriptService } from "../manuscript/service";
import { loadCharTable, normalizeText } from "./repository";
import { searchParamsSchema } from "./schemas";
import { createSearchService, SearchError, type SearchResult } from "./service";
import { normalizeWithMap } from "./text";
import { createSeriesService } from "../series/service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const many = { max: 10_000, windowSeconds: 3600 };
const svc = createSearchService({ sql, limit: many });
const books = createManuscriptService({ sql });
const entities = createEntityService({ sql, limit: many });

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`busqueda${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

const doc = (...paragraphs: string[]): DocNode => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});

async function addScene(userId: string, chapterId: string, title: string, ...paragraphs: string[]) {
  const scene = await books.createScene(userId, chapterId, title);
  await books.saveContent(userId, scene.id, { content: doc(...paragraphs), baseVersion: 1 });
  return scene.id;
}

async function addBook(userId: string, title = "Novela") {
  const project = await books.createProject(userId, title);
  const chapter = await books.createChapter(userId, project.id, "I");
  return { projectId: project.id, chapterId: chapter.id };
}

const sagas = createSeriesService({ sql });
const createSeries = async (userId: string) => (await sagas.createSeries(userId, "Saga")).id;
/** En el orden en que se llama: la posición la pone el servicio, al final. */
const joinSeries = (userId: string, projectId: string, seriesId: string) =>
  sagas.addProject(userId, seriesId, projectId);

const params = (q: string, more: Record<string, string> = {}) => searchParamsSchema.parse({ q, ...more });
const scenesOf = (r: SearchResult) => r.books.flatMap((b) => b.chapters.flatMap((c) => c.scenes));
const idsOf = (r: SearchResult) => scenesOf(r).map((s) => s.id);
const isNotFound = (e: unknown) => e instanceof SearchError && e.code === "not_found";

let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

describe("migración 0009", () => {
  it("search_text se genera al guardar como app_user y la vista live_scenes la ve", async () => {
    const { chapterId } = await addBook(alice);
    const id = await addScene(alice, chapterId, "s", "El ÁNGEL del Año");
    const [row] = await withUser(sql, alice, (tx) =>
      tx<{ search_text: string }[]>`SELECT search_text FROM sunwriter.live_scenes WHERE id = ${id}`);
    expect(row.search_text).toBe("el angel del ano");
  });

  it("updated_at no cambia al reescribir solo content_text, y sí en cualquier otra edición", async () => {
    const { chapterId } = await addBook(alice);
    const id = await addScene(alice, chapterId, "s", "uno");
    const stamp = async () => (await books.getScene(alice, id)).updated_at.getTime();
    const before = await stamp();
    await withUser(sql, alice, (tx) => tx`UPDATE sunwriter.scenes SET content_text = 'dos' WHERE id = ${id}`);
    expect(await stamp()).toBe(before);
    await books.updateSceneMeta(alice, id, { title: "otro" });
    expect(await stamp()).toBeGreaterThan(before);
  });

  it("la normalización carácter a carácter coincide con la de Postgres", async () => {
    let text = "Œ œ ß Æ ½ № … — « » 🌅 Jose\u0301 İ ǅ Σ ς ﬁ";
    for (let code = 0x20; code <= 0x24f; code++) if (code < 0x7f || code > 0x9f) text += String.fromCodePoint(code);
    await withUser(sql, alice, async (tx) => {
      const table = await loadCharTable(tx, [text]);
      expect(normalizeWithMap(text, table).normalized).toBe(await normalizeText(tx, text));
    });
  });
});

describe("búsqueda en un libro", () => {
  it("encuentra con y sin tildes, con el total y los fragmentos resaltables", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const id = await addScene(alice, chapterId, "s", "El Ángel cayó.", "Otro angel, el mismo año.");
    for (const q of ["angel", "ÁNGEL", "Ángel"]) {
      const res = await svc.searchProject(alice, projectId, params(q));
      expect(res.nextCursor).toBeNull();
      expect(res.books).toMatchObject([{ id: projectId, title: "Novela", chapters: [{ id: chapterId, title: "I" }] }]);
      const [scene] = scenesOf(res);
      expect(scene).toMatchObject({ id, title: "s", matchCount: 2 });
      expect(scene.fragments.flatMap((f) => f.matches.map((m) => f.text.slice(m.start, m.end))))
        .toEqual(["Ángel", "angel"]);
    }
    expect(idsOf(await svc.searchProject(alice, projectId, params("ano")))).toEqual([id]);
    expect(idsOf(await svc.searchProject(alice, projectId, params("cayó. Otro")))).toEqual([]); // cruza párrafos
  });

  it("%, _ y \\ se buscan como texto normal", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const id = await addScene(alice, chapterId, "s", "Un 100% seguro_de C:\\faro");
    await addScene(alice, chapterId, "t", "Un 1000 seguroXde C:faro");
    for (const q of ["0%", "o_d", ":\\f"]) {
      expect(idsOf(await svc.searchProject(alice, projectId, params(q)))).toEqual([id]);
    }
    expect(idsOf(await svc.searchProject(alice, projectId, params("%%")))).toEqual([]);
  });

  it("una consulta que queda vacía al normalizar no devuelve nada", async () => {
    const { projectId, chapterId } = await addBook(alice);
    await addScene(alice, chapterId, "s", "texto");
    expect(await svc.searchProject(alice, projectId, params("\u0301\u0301")))
      .toEqual({ books: [], nextCursor: null, unit: "scenes", totalScenes: 0, totalChapters: 0 });
  });

  it("da el número de cada capítulo entre los vivos, con la numeración del libro", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const gone = await books.createChapter(alice, projectId, "borrado");
    const extra = await books.createChapter(alice, projectId, "Extra");
    const last = await books.createChapter(alice, projectId, "III");
    for (const id of [chapterId, extra.id, last.id]) await addScene(alice, id, "s", "faro");
    await books.deleteChapter(alice, gone.id);
    await books.updateChapter(alice, extra.id, { numbered: false });
    await books.updateProject(alice, projectId, { chapter_numbering: "roman" });

    const res = await svc.searchProject(alice, projectId, params("faro"));
    expect(res.books[0].chapters.map((c) => [c.title, c.number, c.numbering]))
      .toEqual([["I", 1, "roman"], ["Extra", null, "roman"], ["III", 2, "roman"]]);
  });

  it("no devuelve escenas ni capítulos en la papelera", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const kept = await addScene(alice, chapterId, "a", "faro");
    const gone = await addScene(alice, chapterId, "b", "faro");
    const other = await books.createChapter(alice, projectId, "II");
    await addScene(alice, other.id, "c", "faro");
    await books.deleteScene(alice, gone);
    await books.deleteChapter(alice, other.id);
    expect(idsOf(await svc.searchProject(alice, projectId, params("faro")))).toEqual([kept]);
  });

  it("en orden de lectura y paginada sin repetir ni saltar", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const two = await books.createChapter(alice, projectId, "II");
    const c = await addScene(alice, two.id, "c", "faro");
    const a = await addScene(alice, chapterId, "a", "faro");
    await addScene(alice, chapterId, "sin", "nada");
    const b = await addScene(alice, chapterId, "b", "faro");
    const d = await addScene(alice, two.id, "d", "faro");
    await books.moveChapter(alice, two.id, { afterId: null, beforeId: chapterId });

    const seen: string[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: SearchResult = await svc.searchProject(
        alice, projectId, params("faro", { limit: "3", ...(cursor ? { cursor } : {}) }));
      seen.push(...idsOf(res));
      cursor = res.nextCursor;
      pages++;
    } while (cursor);
    expect(seen).toEqual([c, d, a, b]);
    expect(pages).toBe(2);
    // Justo el tamaño de la página: no hay siguiente.
    expect((await svc.searchProject(alice, projectId, params("faro", { limit: "4" }))).nextCursor).toBeNull();
  });
});

describe("total de escenas", () => {
  it("en el libro: el total en la primera página, null con cursor y 0 sin resultados, sin contar la papelera ni lo ajeno", async () => {
    const { projectId, chapterId } = await addBook(alice);
    for (const title of ["a", "b", "c"]) await addScene(alice, chapterId, title, "faro y faro");
    await books.deleteScene(alice, await addScene(alice, chapterId, "borrada", "faro"));
    const gone = await books.createChapter(alice, projectId, "II");
    await addScene(alice, gone.id, "con el capítulo", "faro");
    await books.deleteChapter(alice, gone.id);
    await addScene(alice, (await addBook(alice)).chapterId, "otro libro", "faro");
    await addScene(bob, (await addBook(bob)).chapterId, "ajena", "faro");

    const first = await svc.searchProject(alice, projectId, params("faro", { limit: "2" }));
    expect(first.totalScenes).toBe(3); // escenas, no coincidencias
    const second = await svc.searchProject(alice, projectId, params("faro", { limit: "2", cursor: first.nextCursor! }));
    expect(second.totalScenes).toBeNull();
    expect(idsOf(second)).toHaveLength(1);
    expect((await svc.searchProject(alice, projectId, params("nada de eso"))).totalScenes).toBe(0);
  });

  it("en la saga: cuenta todos sus libros y ninguno de fuera", async () => {
    const series = await createSeries(alice);
    const one = await addBook(alice);
    const two = await addBook(alice);
    await joinSeries(alice, one.projectId, series);
    await joinSeries(alice, two.projectId, series);
    await addScene(alice, one.chapterId, "a", "faro");
    await addScene(alice, two.chapterId, "b", "faro");
    await addScene(alice, two.chapterId, "c", "faro");
    await addScene(alice, (await addBook(alice)).chapterId, "fuera", "faro");

    const first = await svc.searchSeries(alice, series, params("faro", { limit: "1" }));
    expect(first.totalScenes).toBe(3);
    const second = await svc.searchSeries(alice, series, params("faro", { limit: "1", cursor: first.nextCursor! }));
    expect(second.totalScenes).toBeNull();
  });
});

describe("libros sin escenas", () => {
  const withoutScenes = (projectId: string) => books.updateProject(alice, projectId, { without_scenes: true });

  it("en el libro: se cuenta en capítulos, con el total en la primera página y la paginación por escena", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const two = await books.createChapter(alice, projectId, "II");
    for (const id of [chapterId, chapterId, two.id]) await addScene(alice, id, "", "faro");
    expect(await svc.searchProject(alice, projectId, params("faro")))
      .toMatchObject({ unit: "scenes", totalScenes: 3, totalChapters: 2, books: [{ withoutScenes: false }] });

    await withoutScenes(projectId);
    const first = await svc.searchProject(alice, projectId, params("faro", { limit: "1" }));
    expect(first).toMatchObject({ unit: "chapters", totalScenes: 3, totalChapters: 2, books: [{ withoutScenes: true }] });
    const second = await svc.searchProject(alice, projectId, params("faro", { limit: "2", cursor: first.nextCursor! }));
    expect(second).toMatchObject({ unit: "chapters", totalScenes: null, totalChapters: null });
    expect(idsOf(second)).toHaveLength(2);
    expect(await svc.searchProject(alice, projectId, params("nada de eso")))
      .toMatchObject({ unit: "chapters", totalScenes: 0, totalChapters: 0 });
  });

  it("en una saga mezclada: cada libro dice su modo y se cuenta en capítulos aunque el otro no tenga resultados", async () => {
    const series = await createSeries(alice);
    const one = await addBook(alice, "Con");
    const two = await addBook(alice, "Sin");
    await joinSeries(alice, one.projectId, series);
    await joinSeries(alice, two.projectId, series);
    await withoutScenes(two.projectId);
    await addScene(alice, one.chapterId, "a", "faro");
    await addScene(alice, one.chapterId, "b", "faro");
    await addScene(alice, two.chapterId, "", "faro y torre");

    const res = await svc.searchSeries(alice, series, params("faro"));
    expect(res).toMatchObject({ unit: "chapters", totalScenes: 3, totalChapters: 2 });
    expect(res.books.map((b) => [b.title, b.withoutScenes])).toEqual([["Con", false], ["Sin", true]]);

    await addScene(alice, one.chapterId, "c", "puerto");
    expect(await svc.searchSeries(alice, series, params("puerto")))
      .toMatchObject({ unit: "chapters", totalChapters: 1, books: [{ withoutScenes: false }] });
  });
});

describe("búsqueda en una saga", () => {
  it("agrupa por libro en el orden de la saga y pagina entre libros", async () => {
    const series = await createSeries(alice);
    const one = await addBook(alice, "Uno");
    const two = await addBook(alice, "Dos");
    const outside = await addBook(alice, "Fuera");
    await joinSeries(alice, two.projectId, series);
    await joinSeries(alice, one.projectId, series);
    const inOne = await addScene(alice, one.chapterId, "en uno", "faro");
    const inTwo = await addScene(alice, two.chapterId, "en dos", "faro");
    await addScene(alice, outside.chapterId, "fuera", "faro");

    const res = await svc.searchSeries(alice, series, params("faro"));
    expect(res.books.map((b) => b.title)).toEqual(["Dos", "Uno"]);
    expect(idsOf(res)).toEqual([inTwo, inOne]);

    const first = await svc.searchSeries(alice, series, params("faro", { limit: "1" }));
    const second = await svc.searchSeries(alice, series, params("faro", { limit: "1", cursor: first.nextCursor! }));
    expect([...idsOf(first), ...idsOf(second)]).toEqual([inTwo, inOne]);
    expect(second.nextCursor).toBeNull();
  });
});

describe("aislamiento", () => {
  it("lo ajeno o inexistente responde not_found y el texto ajeno nunca aparece", async () => {
    const series = await createSeries(alice);
    const mine = await addBook(alice);
    await joinSeries(alice, mine.projectId, series);
    await addScene(alice, mine.chapterId, "s", "secreto de Alice");
    const theirs = await addBook(bob);

    await expect(svc.searchProject(bob, mine.projectId, params("secreto"))).rejects.toSatisfy(isNotFound);
    await expect(svc.searchSeries(bob, series, params("secreto"))).rejects.toSatisfy(isNotFound);
    await expect(svc.searchProject(alice, "00000000-0000-4000-8000-000000000000", params("secreto")))
      .rejects.toSatisfy(isNotFound);
    // Ni con un cursor que apunte antes de lo ajeno.
    expect((await svc.searchProject(bob, theirs.projectId, params("secreto"))).books).toEqual([]);
  });
});

describe("renombrar una ficha", () => {
  const mention = (id: string, label: string): DocNode => ({ type: "mention", attrs: { id, label } });
  const mdoc = (...nodes: DocNode[]): DocNode => ({ type: "doc", content: [{ type: "paragraph", content: nodes }] });
  const text = (value: string): DocNode => ({ type: "text", text: value });
  const rename = (userId: string, id: string, baseVersion: number, name: string) =>
    entities.updateEntity(userId, id, updateEntitySchema.parse({ baseVersion, name }));

  /** Fila de la escena tal como está en la BD, también si está en la papelera. */
  const row = async (id: string) => (await owner<{
    content_text: string; version: number; updated_at: Date; content: DocNode;
  }[]>`SELECT content_text, version, updated_at, content FROM sunwriter.scenes WHERE id = ${id}`)[0];

  async function sceneWith(userId: string, chapterId: string, ...nodes: DocNode[]) {
    const scene = await books.createScene(userId, chapterId, "s");
    await books.saveContent(userId, scene.id, { content: mdoc(...nodes), baseVersion: 1 });
    return scene.id;
  }

  /** Espera a que haya `n` consultas paradas en un bloqueo: así el orden de la prueba no depende del azar. */
  async function waitForBlocked(n: number) {
    for (let i = 0; i < 200; i++) {
      const [{ count }] = await owner<{ count: number }[]>`
        SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock'`;
      if (count >= n) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    throw new Error(`No llegaron a esperar ${n} consultas`);
  }

  /** Retiene la fila de la escena mientras `start` lanza lo que tiene que chocar con ella. */
  async function whileSceneLocked(sceneId: string, start: () => Promise<Promise<unknown>[]>) {
    let pending: Promise<unknown>[] = [];
    await owner.begin(async (tx) => {
      await tx`SELECT id FROM sunwriter.scenes WHERE id = ${sceneId} FOR UPDATE`;
      pending = await start();
    });
    await Promise.all(pending);
  }

  it("la búsqueda ve el nombre nuevo sin tocar version, updated_at ni el documento", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ana");
    const id = await sceneWith(alice, chapterId, mention(ana.id, "Ana"), text(" abrió. Y "), mention(ana.id, "Ana"));
    const before = await row(id);

    await rename(alice, ana.id, 1, "Berta María");
    const after = await row(id);
    expect(after).toEqual({ ...before, content_text: "Berta María abrió. Y Berta María" });
    expect(idsOf(await svc.searchProject(alice, projectId, params("berta")))).toEqual([id]);
    expect(idsOf(await svc.searchProject(alice, projectId, params("ana")))).toEqual([]);
    expect((await books.getScene(alice, id)).word_count).toBe(6);
  });

  it("alcanza los demás libros de la saga y las escenas en la papelera", async () => {
    const series = await createSeries(alice);
    const one = await addBook(alice);
    const two = await addBook(alice);
    await joinSeries(alice, one.projectId, series);
    await joinSeries(alice, two.projectId, series);
    const eva = await addSeriesEntity(entities, alice, series, "Eva");
    const first = await sceneWith(alice, one.chapterId, mention(eva.id, "Eva"));
    const second = await sceneWith(alice, two.chapterId, mention(eva.id, "Eva"));
    await books.deleteScene(alice, second);

    await rename(alice, eva.id, 1, "Lilith");
    expect((await row(first)).content_text).toBe("Lilith");
    expect((await row(second)).content_text).toBe("Lilith");
    await books.restoreScene(alice, second);
    expect(idsOf(await svc.searchSeries(alice, series, params("lilith")))).toEqual([first, second]);
  });

  it("guardar o restaurar con un label viejo escribe el nombre actual", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ana");
    const id = await sceneWith(alice, chapterId, mention(ana.id, "Ana"));
    const old = await books.createManualVersion(alice, id);
    await rename(alice, ana.id, 1, "Berta");

    const stale = mdoc(mention(ana.id.toUpperCase(), "Ana"), text(" volvió"));
    await books.saveContent(alice, id, { content: stale, baseVersion: 2 });
    expect((await row(id)).content_text).toBe("Berta volvió");
    await books.restoreVersion(alice, id, old.id, 3);
    expect((await row(id)).content_text).toBe("Berta");
  });

  it("renombrar y guardar a la vez: el guardado no se pierde y queda el nombre nuevo", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ana");
    const id = await sceneWith(alice, chapterId, mention(ana.id, "Ana"));
    await whileSceneLocked(id, async () => {
      const content = mdoc(mention(ana.id, "Ana"), text(" guardado"));
      const save = books.saveContent(alice, id, { content, baseVersion: 2 });
      await waitForBlocked(1); // el guardado ya leyó el nombre y espera la escena
      const renaming = rename(alice, ana.id, 1, "Berta");
      await waitForBlocked(2); // el renombrado espera a la ficha
      return [save, renaming];
    });
    expect(await row(id)).toMatchObject({ content_text: "Berta guardado", version: 3 });
  });

  it("al revés: el guardado que llega durante un renombrado ve el nombre nuevo", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ana");
    const id = await sceneWith(alice, chapterId, mention(ana.id, "Ana"));
    await whileSceneLocked(id, async () => {
      const renaming = rename(alice, ana.id, 1, "Berta");
      await waitForBlocked(1);
      const content = mdoc(mention(ana.id, "Ana"), text(" guardado"));
      const save = books.saveContent(alice, id, { content, baseVersion: 2 });
      await waitForBlocked(2);
      return [renaming, save];
    });
    expect(await row(id)).toMatchObject({ content_text: "Berta guardado", version: 3 });
  });

  it("dos renombrados a la vez en la misma escena: quedan los dos nombres nuevos", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ana");
    const eva = await addProjectEntity(entities, alice, projectId, "Eva");
    const id = await sceneWith(alice, chapterId, mention(ana.id, "Ana"), text(" y "), mention(eva.id, "Eva"));
    await whileSceneLocked(id, async () => {
      const both = [rename(alice, ana.id, 1, "Berta"), rename(alice, eva.id, 1, "Lilith")];
      await waitForBlocked(2);
      return both;
    });
    expect((await row(id)).content_text).toBe("Berta y Lilith");
  });

  it.each(["borrar", "renombrar"])(
    "renombrar y borrar un capítulo a la vez no se interbloquean (llega primero: %s)",
    async (firstToArrive) => {
      const { projectId, chapterId } = await addBook(alice);
      const ana = await addProjectEntity(entities, alice, projectId, "Ana");
      // Ids descendentes en orden de lectura: el peor caso, que con ids al azar solo saldría a veces.
      const ids = [randomUUID(), randomUUID(), randomUUID()].sort().reverse();
      for (const id of ids) {
        const created = await books.createScene(alice, chapterId, "s");
        await owner`UPDATE sunwriter.scenes SET id = ${id} WHERE id = ${created.id}`;
        await books.saveContent(alice, id, { content: mdoc(mention(ana.id, "Ana")), baseVersion: 1 });
      }

      await whileSceneLocked(ids[1], async () => {
        const remove = () => books.deleteChapter(alice, chapterId);
        const renaming = () => rename(alice, ana.id, 1, "Berta");
        const [start, then] = firstToArrive === "borrar" ? [remove, renaming] : [renaming, remove];
        // allSettled desde ya: si una falla, no queda un rechazo sin atender mientras se espera a la otra.
        const one = Promise.allSettled([start()]);
        await waitForBlocked(1);
        const two = Promise.allSettled([then()]);
        await waitForBlocked(2);
        return [one, two].map((p) => p.then(([r]) => {
          if (r.status === "rejected") throw r.reason;
        }));
      });
      for (const id of ids) expect((await row(id)).content_text).toBe("Berta");
    },
  );

  it("apariciones: por mención, a mano o ambas", async () => {
    const { projectId, chapterId } = await addBook(alice);
    const ana = await addProjectEntity(entities, alice, projectId, "Ána");
    const twin = await addProjectEntity(entities, alice, projectId, "Ána");
    const mentioned = await sceneWith(alice, chapterId, mention(ana.id, "Ána"));
    const typed = await sceneWith(alice, chapterId, text("Llegó ANA."));
    const both = await sceneWith(alice, chapterId, mention(ana.id, "Ána"), text(" o ana"));
    await sceneWith(alice, chapterId, text("Anabel y Mariana"));
    await sceneWith(alice, chapterId, mention(twin.id, "Ána"), text(" sola")); // otra ficha, mismo nombre
    const trashed = await sceneWith(alice, chapterId, text("ana"));
    await books.deleteScene(alice, trashed);

    const res = await entities.listEntityScenes(alice, ana.id);
    expect(res.books.flatMap((b) => b.scenes.map((s) => [s.id, s.foundBy]))).toEqual([
      [mentioned, ["mention"]], [typed, ["text"]], [both, ["mention", "text"]],
    ]);
  });

  it("apariciones a mano: una ficha de saga busca en todos sus libros y una de libro solo en el suyo", async () => {
    const series = await createSeries(alice);
    const one = await addBook(alice);
    const two = await addBook(alice);
    await joinSeries(alice, one.projectId, series);
    await joinSeries(alice, two.projectId, series);
    const eva = await addSeriesEntity(entities, alice, series, "Eva Luna");
    const loose = await addBook(alice);
    const local = await addProjectEntity(entities, alice, loose.projectId, "Eva Luna");
    const own = await sceneWith(alice, loose.chapterId, text("Eva Luna, suelta"));
    const first = await sceneWith(alice, one.chapterId, text("eva luna"));
    const second = await sceneWith(alice, two.chapterId, text("Eva Luna, otra vez"));
    await sceneWith(alice, two.chapterId, text("Eva sola"));
    const other = await addBook(bob);
    await sceneWith(bob, other.chapterId, text("Eva Luna"));

    const ids = async (id: string) =>
      (await entities.listEntityScenes(alice, id)).books.flatMap((b) => b.scenes.map((s) => s.id));
    expect(await ids(eva.id)).toEqual([first, second]);
    expect(await ids(local.id)).toEqual([own]);
  });
});
