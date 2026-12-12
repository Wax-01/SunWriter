import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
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

  it("varias escenas creadas a la vez quedan con posiciones distintas (reintento ante choque)", async () => {
    const { project, ch2 } = await seedBook();
    await Promise.all(Array.from({ length: 6 }, (_, i) => svc.createScene(alice, ch2.id, `n${i}`)));
    const chapter = (await svc.getOutline(alice, project.id)).chapters.find((c) => c.id === ch2.id)!;
    expect(new Set(chapter.scenes.map((s) => s.position)).size).toBe(6);
  });

  it("borrar un libro borra sus capítulos y escenas", async () => {
    const { project, a } = await seedBook();
    await svc.deleteProject(alice, project.id);
    await expectError(svc.getScene(alice, a.id), "not_found");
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
