import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createEntitySchema } from "../entities/schemas";
import { createEntityService } from "../entities/service";
import type { DocNode } from "./content";
import { createManuscriptService, ManuscriptError, type ManuscriptService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`manuscrito${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

const doc = (...paragraphs: string[]): DocNode => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});

async function expectError(p: Promise<unknown>, code: ManuscriptError["code"]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof ManuscriptError && e.code === code);
}

const svc: ManuscriptService = createManuscriptService({ sql });
let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

/** Libro con capítulos ["I", "II"] y escenas ["a", "b", "c"] en el capítulo I. */
async function seedBook(userId = alice) {
  const project = await svc.createProject(userId, "Novela");
  const ch1 = await svc.createChapter(userId, project.id, "I");
  const ch2 = await svc.createChapter(userId, project.id, "II");
  const a = await svc.createScene(userId, ch1.id, "a");
  const b = await svc.createScene(userId, ch1.id, "b");
  const c = await svc.createScene(userId, ch1.id, "c");
  return { project, ch1, ch2, a, b, c };
}

const titles = async (userId: string, projectId: string) =>
  (await svc.getOutline(userId, projectId)).chapters.map((c) => [c.title, c.scenes.map((s) => s.title)]);

describe("estructura y orden", () => {
  it("capítulos y escenas se agregan al final, en orden", async () => {
    const { project } = await seedBook();
    expect(await titles(alice, project.id)).toEqual([["I", ["a", "b", "c"]], ["II", []]]);
    expect((await svc.listProjects(alice)).map((p) => p.id)).toContain(project.id);
  });

  it("mover una escena cambia una sola posición y el manuscrito lo refleja", async () => {
    const { project, a, b, c } = await seedBook();
    const moved = await svc.moveScene(alice, c.id, { afterId: null, beforeId: a.id }); // c al principio
    expect(moved.position < a.position).toBe(true);
    await svc.moveScene(alice, a.id, { afterId: b.id, beforeId: null }); // a al final
    expect(await titles(alice, project.id)).toEqual([["I", ["c", "b", "a"]], ["II", []]]);
    const manuscript = await svc.getManuscript(alice, project.id);
    expect(manuscript.chapters[0].scenes.map((s) => s.title)).toEqual(["c", "b", "a"]);
  });

  it("mover capítulos", async () => {
    const { project, ch1, ch2 } = await seedBook();
    await svc.moveChapter(alice, ch2.id, { afterId: null, beforeId: ch1.id });
    expect((await titles(alice, project.id)).map(([t]) => t)).toEqual(["II", "I"]);
  });

  it("movimientos inválidos: entre capítulos (pendiente), sin vecinos o con vecinos desordenados", async () => {
    const { ch2, a, b, c } = await seedBook();
    const other = await svc.createScene(alice, ch2.id, "x");
    await expectError(svc.moveScene(alice, a.id, { afterId: other.id, beforeId: null }), "invalid_move");
    await expectError(svc.moveScene(alice, a.id, { afterId: null, beforeId: null }), "invalid_move");
    await expectError(svc.moveScene(alice, a.id, { afterId: c.id, beforeId: b.id }), "stale_move");
  });

  it("escenas: una vista desactualizada da stale_move y no cambia el orden", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    const unchanged = async (scenes: string[]) =>
      expect(await titles(alice, project.id)).toEqual([["I", scenes], ["II", []]]);

    await expectError(svc.moveScene(alice, a.id, { afterId: b.id, beforeId: null }), "stale_move"); // b no es la última
    await unchanged(["a", "b", "c"]);
    await expectError(svc.moveScene(alice, a.id, { afterId: null, beforeId: c.id }), "stale_move"); // sin a, la primera es b
    await unchanged(["a", "b", "c"]);
    const d = await svc.createScene(alice, ch1.id, "d");
    await expectError(svc.moveScene(alice, a.id, { afterId: b.id, beforeId: d.id }), "stale_move"); // c está en medio
    await unchanged(["a", "b", "c", "d"]);
  });

  it("capítulos: una vista desactualizada da stale_move y no cambia el orden", async () => {
    const { project, ch1, ch2 } = await seedBook();
    const ch3 = await svc.createChapter(alice, project.id, "III");
    const unchanged = async (chapters: string[]) =>
      expect((await titles(alice, project.id)).map(([t]) => t)).toEqual(chapters);

    await expectError(svc.moveChapter(alice, ch1.id, { afterId: ch2.id, beforeId: null }), "stale_move"); // II no es el último
    await unchanged(["I", "II", "III"]);
    await expectError(svc.moveChapter(alice, ch1.id, { afterId: null, beforeId: ch3.id }), "stale_move"); // sin I, el primero es II
    await unchanged(["I", "II", "III"]);
    const ch4 = await svc.createChapter(alice, project.id, "IV");
    await expectError(svc.moveChapter(alice, ch1.id, { afterId: ch2.id, beforeId: ch4.id }), "stale_move"); // III está en medio
    await unchanged(["I", "II", "III", "IV"]);
  });

  it("mover entre dos vecinos contiguos: escenas y capítulos", async () => {
    const { project, ch1, ch2, a, b, c } = await seedBook();
    await svc.moveScene(alice, c.id, { afterId: a.id, beforeId: b.id });
    const ch3 = await svc.createChapter(alice, project.id, "III");
    await svc.moveChapter(alice, ch3.id, { afterId: ch1.id, beforeId: ch2.id });
    expect(await titles(alice, project.id)).toEqual([["I", ["a", "c", "b"]], ["III", []], ["II", []]]);
  });

  /**
   * Prueba todos los pares de vecinos (null o cualquiera de los otros) al mover el segundo de 4 elementos.
   * El resultado esperado sale del orden que hay antes de cada intento: cualquier otro error (p. ej. el
   * choque con el UNIQUE) hace fallar la prueba.
   */
  async function checkEveryNeighborPair(
    ids: string[],
    readOrder: () => Promise<string[]>,
    move: (id: string, target: { afterId: string | null; beforeId: string | null }) => Promise<unknown>,
  ) {
    const x = ids[1];
    const options = [null, ...ids.filter((id) => id !== x)];
    for (const afterId of options) {
      for (const beforeId of options) {
        const order = await readOrder();
        const rest = order.filter((id) => id !== x);
        const index = afterId === null ? 0 : rest.indexOf(afterId) + 1; // dónde caería x
        const attempt = move(x, { afterId, beforeId });
        if (!afterId && !beforeId) await expectError(attempt, "invalid_move");
        else if ((rest[index] ?? null) !== beforeId) await expectError(attempt, "stale_move");
        else {
          await attempt;
          expect(await readOrder()).toEqual(rest.toSpliced(index, 0, x));
          continue;
        }
        expect(await readOrder()).toEqual(order);
      }
    }
  }

  it("escenas: cualquier par de vecinos se acepta o se rechaza sin errores inesperados", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    const d = await svc.createScene(alice, ch1.id, "d");
    await checkEveryNeighborPair(
      [a.id, b.id, c.id, d.id],
      async () => (await svc.getOutline(alice, project.id)).chapters[0].scenes.map((s) => s.id),
      (id, target) => svc.moveScene(alice, id, target),
    );
  }, 30_000);

  it("capítulos: cualquier par de vecinos se acepta o se rechaza sin errores inesperados", async () => {
    const { project, ch1, ch2 } = await seedBook();
    const ch3 = await svc.createChapter(alice, project.id, "III");
    const ch4 = await svc.createChapter(alice, project.id, "IV");
    await checkEveryNeighborPair(
      [ch1.id, ch2.id, ch3.id, ch4.id],
      async () => (await svc.getOutline(alice, project.id)).chapters.map((c) => c.id),
      (id, target) => svc.moveChapter(alice, id, target),
    );
  }, 30_000);

  it("varias escenas creadas a la vez quedan con posiciones distintas (reintento ante choque)", async () => {
    const { project, ch2 } = await seedBook();
    await Promise.all(Array.from({ length: 6 }, (_, i) => svc.createScene(alice, ch2.id, `n${i}`)));
    const chapter = (await svc.getOutline(alice, project.id)).chapters.find((c) => c.id === ch2.id)!;
    expect(new Set(chapter.scenes.map((s) => s.position)).size).toBe(6);
  });

  it("borrar un libro borra sus capítulos y escenas, también los que estaban en la papelera", async () => {
    const { project, ch2, a } = await seedBook();
    await svc.deleteChapter(alice, ch2.id);
    await svc.deleteProject(alice, project.id);
    await expectError(svc.getScene(alice, a.id), "not_found");
    await expectError(svc.restoreChapter(alice, ch2.id), "not_found");
  });
});

describe("autoguardado", () => {
  it("guarda, sube la versión y deriva el texto en el servidor", async () => {
    const { a } = await seedBook();
    const r = await svc.saveContent(alice, a.id, { content: doc("Era una noche oscura.", "Llovía."), baseVersion: 1 });
    expect(r).toMatchObject({ version: 2, wordCount: 5 });
    const scene = await svc.getScene(alice, a.id);
    expect(scene.content).toEqual(doc("Era una noche oscura.", "Llovía."));
    expect(scene.word_count).toBe(5);
  });

  it("bloqueo optimista: un guardado con versión vieja no sobrescribe", async () => {
    const { a } = await seedBook();
    await svc.saveContent(alice, a.id, { content: doc("pestaña 1"), baseVersion: 1 });
    await expect(svc.saveContent(alice, a.id, { content: doc("pestaña 2"), baseVersion: 1 })).rejects.toSatisfy(
      (e) => e instanceof ManuscriptError && e.code === "version_conflict" && e.details?.currentVersion === 2,
    );
    expect((await svc.getScene(alice, a.id)).content).toEqual(doc("pestaña 1"));
  });

  it("rechaza documentos inválidos antes de tocar la BD", async () => {
    const { a } = await seedBook();
    await expectError(svc.saveContent(alice, a.id, { content: { type: "paragraph" }, baseVersion: 1 }), "invalid_document");
  });

  it("copias automáticas: como máximo una por intervalo", async () => {
    const { a, b } = await seedBook();
    await svc.saveContent(alice, a.id, { content: doc("uno"), baseVersion: 1 });
    await svc.saveContent(alice, a.id, { content: doc("dos"), baseVersion: 2 });
    expect(await svc.listVersions(alice, a.id)).toHaveLength(1); // intervalo de 10 min: solo la primera

    const always = createManuscriptService({ sql, autoVersionIntervalSeconds: 0 });
    await always.saveContent(alice, b.id, { content: doc("uno"), baseVersion: 1 });
    await always.saveContent(alice, b.id, { content: doc("dos"), baseVersion: 2 });
    expect(await always.listVersions(alice, b.id)).toHaveLength(2);
  });
});

describe("historial de versiones", () => {
  it("restaurar recupera el contenido y guarda antes una copia del estado actual", async () => {
    const { a } = await seedBook();
    await svc.saveContent(alice, a.id, { content: doc("borrador original"), baseVersion: 1 });
    const manual = await svc.createManualVersion(alice, a.id);
    await svc.saveContent(alice, a.id, { content: doc("versión que no me gustó"), baseVersion: 2 });

    const restored = await svc.restoreVersion(alice, a.id, manual.id, 3);
    expect(restored).toMatchObject({ version: 4, content: doc("borrador original") });
    const versions = await svc.listVersions(alice, a.id);
    const contents = await Promise.all(versions.map((v) => svc.getVersion(alice, a.id, v.id)));
    expect(contents.map((v) => v.content)).toContainEqual(doc("versión que no me gustó")); // se puede deshacer
  });

  it("restaurar con una versión base vieja da conflicto", async () => {
    const { a } = await seedBook();
    const v = await svc.createManualVersion(alice, a.id);
    await svc.saveContent(alice, a.id, { content: doc("cambio"), baseVersion: 1 });
    await expectError(svc.restoreVersion(alice, a.id, v.id, 1), "version_conflict");
  });
});

describe("menciones y scene_entities", () => {
  const ents = createEntityService({ sql });
  const mention = (id: unknown): DocNode => ({ type: "mention", attrs: { id, label: "X" } });
  const mdoc = (...ids: unknown[]): DocNode => ({
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hola " }, ...ids.map(mention)] }],
  });
  const character = (name: string) => createEntitySchema.parse({ kind: "character", name });
  const rows = (userId: string, sceneId: string) =>
    withUser(sql, userId, async (tx) =>
      (await tx<{ entity_id: string }[]>`SELECT entity_id FROM sunwriter.scene_entities WHERE scene_id = ${sceneId}`)
        .map((r) => r.entity_id).sort());
  const sorted = (...ids: string[]) => [...ids].sort();
  const newSeries = (userId: string) =>
    withUser(sql, userId, async (tx) =>
      (await tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga') RETURNING id`)[0].id);
  const joinSeries = (userId: string, projectId: string, seriesId: string) =>
    withUser(sql, userId, (tx) =>
      tx`UPDATE sunwriter.projects SET series_id = ${seriesId}, series_position = 'a0' WHERE id = ${projectId}`);

  it("guardar agrega las nuevas, quita las que ya no están y cuenta una vez las repetidas", async () => {
    const { project, a } = await seedBook();
    const [A, B, C] = [await ents.createProjectEntity(alice, project.id, character("A")),
      await ents.createProjectEntity(alice, project.id, character("B")),
      await ents.createProjectEntity(alice, project.id, character("C"))];
    const r1 = await svc.saveContent(alice, a.id, { content: mdoc(A.id, B.id, A.id), baseVersion: 1 });
    expect(r1.ignoredMentions).toEqual([]);
    expect(await rows(alice, a.id)).toEqual(sorted(A.id, B.id));
    await svc.saveContent(alice, a.id, { content: mdoc(B.id, C.id), baseVersion: 2 });
    expect(await rows(alice, a.id)).toEqual(sorted(B.id, C.id));
    await svc.saveContent(alice, a.id, { content: doc("sin menciones"), baseVersion: 3 });
    expect(await rows(alice, a.id)).toEqual([]);
  });

  it("acepta un UUID en mayúsculas sin listarlo como ignorado", async () => {
    const { project, a } = await seedBook();
    const A = await ents.createProjectEntity(alice, project.id, character("A"));
    const r = await svc.saveContent(alice, a.id, { content: mdoc(A.id.toUpperCase()), baseVersion: 1 });
    expect(r.ignoredMentions).toEqual([]);
    expect(await rows(alice, a.id)).toEqual([A.id]);
  });

  it("la ficha de la saga del libro entra; las inválidas se ignoran y se informan, sin romper el guardado", async () => {
    const { project, a } = await seedBook();
    const other = await seedBook();
    const seriesId = await newSeries(alice);
    await joinSeries(alice, project.id, seriesId);
    const inSeries = await ents.createSeriesEntity(alice, seriesId, character("Saga"));
    const ok = await ents.createProjectEntity(alice, project.id, character("Libro"));
    const ofOtherBook = await ents.createProjectEntity(alice, other.project.id, character("Otro libro"));
    const otherSeries = await newSeries(alice);
    const ofOtherSeries = await ents.createSeriesEntity(alice, otherSeries, character("Otra saga"));
    const ofBob = await ents.createProjectEntity(bob, (await seedBook(bob)).project.id, character("De Bob"));
    const missing = "00000000-0000-4000-8000-000000000000";
    const notUuid = "no-soy-uuid";

    const saved = await svc.saveContent(alice, a.id, {
      content: mdoc(inSeries.id, ofOtherBook.id, notUuid, ok.id, ofOtherSeries.id, ofBob.id, missing, 42, ofOtherBook.id),
      baseVersion: 1,
    });
    expect(await rows(alice, a.id)).toEqual(sorted(inSeries.id, ok.id));
    expect(saved.ignoredMentions).toEqual([ofOtherBook.id, notUuid, ofOtherSeries.id, ofBob.id, missing]);
    // El nodo sigue en el documento.
    expect(JSON.stringify((await svc.getScene(alice, a.id)).content)).toContain(ofBob.id);
  });

  it("version_conflict no cambia scene_entities", async () => {
    const { project, a } = await seedBook();
    const [A, B] = [await ents.createProjectEntity(alice, project.id, character("A")),
      await ents.createProjectEntity(alice, project.id, character("B"))];
    await svc.saveContent(alice, a.id, { content: mdoc(A.id), baseVersion: 1 });
    await expectError(svc.saveContent(alice, a.id, { content: mdoc(B.id), baseVersion: 1 }), "version_conflict");
    expect(await rows(alice, a.id)).toEqual([A.id]);
  });

  it("escena inexistente o ajena: not_found y nada cambia", async () => {
    const { a } = await seedBook(alice);
    await expectError(svc.saveContent(bob, a.id, { content: mdoc("x"), baseVersion: 1 }), "not_found");
    expect(await rows(alice, a.id)).toEqual([]);
  });

  it("restaurar sincroniza con la versión restaurada y informa las fichas que ya no existen", async () => {
    const { project, a } = await seedBook();
    const [A, B, C] = [await ents.createProjectEntity(alice, project.id, character("A")),
      await ents.createProjectEntity(alice, project.id, character("B")),
      await ents.createProjectEntity(alice, project.id, character("C"))];
    await svc.saveContent(alice, a.id, { content: mdoc(A.id, B.id), baseVersion: 1 });
    const manual = await svc.createManualVersion(alice, a.id);
    await svc.saveContent(alice, a.id, { content: mdoc(C.id), baseVersion: 2 });
    expect(await rows(alice, a.id)).toEqual([C.id]);
    await ents.deleteEntity(alice, B.id);

    const restored = await svc.restoreVersion(alice, a.id, manual.id, 3);
    expect(restored.ignoredMentions).toEqual([B.id]);
    expect(await rows(alice, a.id)).toEqual([A.id]);
  });
});

describe("aislamiento entre escritores", () => {
  it("todo lo de Alice es 'no encontrado' para Bob, sin revelar que existe", async () => {
    const { project, ch1, a } = await seedBook(alice);
    const v = await svc.createManualVersion(alice, a.id);
    await expectError(svc.getOutline(bob, project.id), "not_found");
    await expectError(svc.getManuscript(bob, project.id), "not_found");
    await expectError(svc.getScene(bob, a.id), "not_found");
    // Con la versión correcta tampoco: "no encontrado", nunca "conflicto de versión".
    await expectError(svc.saveContent(bob, a.id, { content: doc("x"), baseVersion: 1 }), "not_found");
    await expectError(svc.createScene(bob, ch1.id, "intrusa"), "not_found");
    await expectError(svc.getVersion(bob, a.id, v.id), "not_found");
    await expectError(svc.deleteProject(bob, project.id), "not_found");
    expect((await svc.listProjects(bob)).map((p) => p.id)).not.toContain(project.id);
    expect((await svc.getScene(alice, a.id)).title).toBe("a");
  });
});
