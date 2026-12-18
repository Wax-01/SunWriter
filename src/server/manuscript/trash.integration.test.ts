// Borrado suave, papelera y limpieza (ADR 0008). Servicio contra un Postgres real.
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import * as repo from "./repository";
import { createEntitySchema } from "../entities/schemas";
import { createEntityService } from "../entities/service";
import type { DocNode } from "./content";
import { createManuscriptService, ManuscriptError, TRASH_RETENTION_DAYS, type ManuscriptService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
// El dueño no está sujeto a RLS: sirve para envejecer lo borrado y para contar filas de verdad.
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`papelera${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

const doc = (...paragraphs: string[]): DocNode => ({
  type: "doc",
  content: paragraphs.map((text) => ({ type: "paragraph", content: [{ type: "text", text }] })),
});
const mention = (id: string): DocNode => ({ type: "mention", attrs: { id, label: "X" } });
const mdoc = (...ids: string[]): DocNode => ({
  type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hola " }, ...ids.map(mention)] }],
});

async function expectError(p: Promise<unknown>, code: ManuscriptError["code"]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof ManuscriptError && e.code === code);
}

const svc: ManuscriptService = createManuscriptService({ sql });
const ents = createEntityService({ sql });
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

const outline = async (userId: string, projectId: string) =>
  (await svc.getOutline(userId, projectId)).chapters.map((c) => [c.title, c.scenes.map((s) => s.title)]);

/** Hace que lo borrado de un libro lleve `days` días en la papelera (solo el dueño puede tocar deleted_at a mano). */
async function ageTrash(projectId: string, days: number) {
  await owner`UPDATE sunwriter.scenes SET deleted_at = deleted_at - make_interval(days => ${days})
              WHERE project_id = ${projectId} AND deleted_at IS NOT NULL`;
  await owner`UPDATE sunwriter.chapters SET deleted_at = deleted_at - make_interval(days => ${days})
              WHERE project_id = ${projectId} AND deleted_at IS NOT NULL`;
}

/** Filas que existen de verdad (con o sin marca de borrado) de un libro, en cada tabla. */
async function rowCounts(projectId: string) {
  const [r] = await owner<{ chapters: number; scenes: number; versions: number; mentions: number }[]>`
    SELECT (SELECT count(*) FROM sunwriter.chapters WHERE project_id = ${projectId})::int AS chapters,
           (SELECT count(*) FROM sunwriter.scenes WHERE project_id = ${projectId})::int AS scenes,
           (SELECT count(*) FROM sunwriter.scene_versions v JOIN sunwriter.scenes s ON s.id = v.scene_id
              WHERE s.project_id = ${projectId})::int AS versions,
           (SELECT count(*) FROM sunwriter.scene_entities e JOIN sunwriter.scenes s ON s.id = e.scene_id
              WHERE s.project_id = ${projectId})::int AS mentions`;
  return r;
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe("borrar", () => {
  it("una escena: marca, responde hasta cuándo se puede restaurar y desaparece de las lecturas", async () => {
    const { project, a, b } = await seedBook();
    await svc.saveContent(alice, b.id, { content: doc("texto de b"), baseVersion: 1 });
    const v = await svc.createManualVersion(alice, a.id);

    const deleted = await svc.deleteScene(alice, a.id);
    expect(deleted.id).toBe(a.id);
    expect(deleted.restorableUntil.getTime() - deleted.deletedAt.getTime()).toBe(TRASH_RETENTION_DAYS * DAY_MS);
    expect(TRASH_RETENTION_DAYS).toBe(7);

    // Estructura (con el word_count de las demás) y manuscrito.
    const o = await svc.getOutline(alice, project.id);
    expect(o.chapters[0].scenes.map((s) => [s.title, s.word_count])).toEqual([["b", 3], ["c", 0]]);
    expect((await svc.getManuscript(alice, project.id)).chapters[0].scenes.map((s) => s.title)).toEqual(["b", "c"]);
    // Escena, versiones.
    await expectError(svc.getScene(alice, a.id), "not_found");
    await expectError(svc.listVersions(alice, a.id), "not_found");
    await expectError(svc.getVersion(alice, a.id, v.id), "not_found");
    // Pero el texto sigue en la base: nada se destruye.
    const [row] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.scene_versions WHERE scene_id = ${a.id}`;
    expect(row.n).toBe(1);
  });

  it("borrar dos veces, o algo inexistente, da not_found", async () => {
    const { ch1, a } = await seedBook();
    await svc.deleteScene(alice, a.id);
    await expectError(svc.deleteScene(alice, a.id), "not_found");
    await svc.deleteChapter(alice, ch1.id);
    await expectError(svc.deleteChapter(alice, ch1.id), "not_found");
    await expectError(svc.deleteScene(alice, "00000000-0000-4000-8000-000000000000"), "not_found");
  });

  it("un capítulo marca sus escenas vivas y devuelve sus ids; las ya borradas conservan su fecha", async () => {
    const { project, ch1, ch2, a, b, c } = await seedBook();
    await svc.deleteScene(alice, b.id);
    const deleted = await svc.deleteChapter(alice, ch1.id);
    expect(deleted.sceneIds).toEqual([a.id, c.id]); // en orden de lectura, sin b
    expect(deleted.restorableUntil.getTime() - deleted.deletedAt.getTime()).toBe(TRASH_RETENTION_DAYS * DAY_MS);

    const rows = await owner<{ id: string; deleted_at: Date; deleted_with_chapter: boolean }[]>`
      SELECT id, deleted_at, deleted_with_chapter FROM sunwriter.scenes WHERE chapter_id = ${ch1.id}`;
    const byId = new Map(rows.map((r) => [r.id, r]));
    expect(byId.get(a.id)).toMatchObject({ deleted_with_chapter: true, deleted_at: deleted.deletedAt });
    expect(byId.get(c.id)).toMatchObject({ deleted_with_chapter: true, deleted_at: deleted.deletedAt });
    expect(byId.get(b.id)!.deleted_with_chapter).toBe(false);
    expect(byId.get(b.id)!.deleted_at.getTime()).toBeLessThan(deleted.deletedAt.getTime());

    expect(await outline(alice, project.id)).toEqual([["II", []]]);
    await expectError(svc.getScene(alice, a.id), "not_found");
    expect((await svc.getManuscript(alice, project.id)).chapters.map((x) => x.id)).toEqual([ch2.id]);
  });

  it("escribir en lo borrado da not_found y no lo hace reaparecer", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    const v = await svc.createManualVersion(alice, a.id);
    await svc.deleteScene(alice, a.id);
    await expectError(svc.saveContent(alice, a.id, { content: doc("sigo escribiendo"), baseVersion: 1 }), "not_found");
    await expectError(svc.updateSceneMeta(alice, a.id, { title: "nuevo" }), "not_found");
    await expectError(svc.updateSceneMeta(alice, a.id, { synopsis: "nueva" }), "not_found");
    await expectError(svc.moveScene(alice, a.id, { afterId: b.id, beforeId: c.id }), "not_found");
    await expectError(svc.createManualVersion(alice, a.id), "not_found");
    await expectError(svc.restoreVersion(alice, a.id, v.id, 1), "not_found");
    expect(await outline(alice, project.id)).toEqual([["I", ["b", "c"]], ["II", []]]);

    await svc.deleteChapter(alice, ch1.id);
    await expectError(svc.renameChapter(alice, ch1.id, "otro"), "not_found");
    await expectError(svc.moveChapter(alice, ch1.id, { afterId: null, beforeId: null }), "not_found");
    await expectError(svc.createScene(alice, ch1.id, "x"), "not_found");
    await expectError(svc.saveContent(alice, b.id, { content: doc("x"), baseVersion: 1 }), "not_found");
    expect(await outline(alice, project.id)).toEqual([["II", []]]);
  });

  it("borrar un libro sigue siendo un borrado real, también de lo que estaba en la papelera", async () => {
    const { project, ch1, b } = await seedBook();
    await svc.createManualVersion(alice, b.id);
    await svc.deleteScene(alice, b.id);
    await svc.deleteChapter(alice, ch1.id);
    expect((await rowCounts(project.id)).scenes).toBe(3);
    await svc.deleteProject(alice, project.id);
    expect(await rowCounts(project.id)).toEqual({ chapters: 0, scenes: 0, versions: 0, mentions: 0 });
  });
});

describe("menciones", () => {
  const character = (name: string) => createEntitySchema.parse({ kind: "character", name });
  const appearances = async (userId: string, entityId: string) =>
    (await ents.listEntityScenes(userId, entityId)).books.flatMap((b) => b.scenes.map((s) => s.title));

  it("'¿en qué escenas aparece?' no muestra lo borrado y lo vuelve a mostrar al restaurar", async () => {
    const { ch1, a, b } = await seedBook();
    const ent = await ents.createProjectEntity(alice, a.project_id, character("Ana"));
    await svc.saveContent(alice, a.id, { content: mdoc(ent.id), baseVersion: 1 });
    await svc.saveContent(alice, b.id, { content: mdoc(ent.id), baseVersion: 1 });
    expect(await appearances(alice, ent.id)).toEqual(["a", "b"]);

    await svc.deleteScene(alice, a.id);
    expect(await appearances(alice, ent.id)).toEqual(["b"]);
    await svc.deleteChapter(alice, ch1.id);
    expect(await appearances(alice, ent.id)).toEqual([]);

    await svc.restoreChapter(alice, ch1.id); // vuelve b, no a (borrada antes)
    expect(await appearances(alice, ent.id)).toEqual(["b"]);
    await svc.restoreScene(alice, a.id);
    expect(await appearances(alice, ent.id)).toEqual(["a", "b"]);
  });

  it("al restaurar se re-sincronizan las menciones desde el contenido (una escena y un capítulo)", async () => {
    const { ch1, a, b } = await seedBook();
    const ent = await ents.createProjectEntity(alice, a.project_id, character("Ana"));
    await svc.saveContent(alice, a.id, { content: mdoc(ent.id), baseVersion: 1 });
    await svc.saveContent(alice, b.id, { content: mdoc(ent.id), baseVersion: 1 });
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch1.id);
    // Mientras estaban borradas, sus filas de scene_entities quedaron desactualizadas (simulado: se quitan).
    await owner`DELETE FROM sunwriter.scene_entities WHERE scene_id IN ${owner([a.id, b.id])}`;
    expect((await rowCounts(a.project_id)).mentions).toBe(0);

    await svc.restoreChapter(alice, ch1.id);
    expect((await rowCounts(a.project_id)).mentions).toBe(1); // b
    await svc.restoreScene(alice, a.id);
    expect((await rowCounts(a.project_id)).mentions).toBe(2);
    expect(await appearances(alice, ent.id)).toEqual(["a", "b"]);
  });
});

describe("orden con elementos borrados", () => {
  it("mover entre dos vecinos vivos con un borrado en medio funciona, incluso si la clave coincide con la del borrado", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    const d = await svc.createScene(alice, ch1.id, "d");
    await svc.deleteScene(alice, b.id);
    // La clave entre a (a0) y c (a2) es a1: justo la de b, que sigue en la base.
    const moved = await svc.moveScene(alice, d.id, { afterId: a.id, beforeId: c.id });
    expect(moved.position).toBe(b.position);
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "d", "c"]], ["II", []]]);
  });

  it("capítulos: lo mismo, con un capítulo borrado entre medio", async () => {
    const { project, ch1, ch2 } = await seedBook();
    const ch3 = await svc.createChapter(alice, project.id, "III");
    const ch4 = await svc.createChapter(alice, project.id, "IV");
    await svc.deleteChapter(alice, ch2.id);
    const moved = await svc.moveChapter(alice, ch4.id, { afterId: ch1.id, beforeId: ch3.id });
    expect(moved.position).toBe(ch2.position);
    expect((await outline(alice, project.id)).map(([t]) => t)).toEqual(["I", "IV", "III"]);
  });

  it("un vecino borrado da stale_move y no cambia nada (escenas y capítulos)", async () => {
    const { project, ch1, ch2, a, b, c } = await seedBook();
    await svc.deleteScene(alice, b.id);
    await expectError(svc.moveScene(alice, c.id, { afterId: b.id, beforeId: null }), "stale_move");
    await expectError(svc.moveScene(alice, a.id, { afterId: null, beforeId: b.id }), "stale_move");
    await svc.deleteChapter(alice, ch2.id);
    await expectError(svc.moveChapter(alice, ch1.id, { afterId: ch2.id, beforeId: null }), "stale_move");
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "c"]]]);
  });

  it("los extremos se calculan sin lo borrado: mover al final con el último borrado", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    await svc.deleteScene(alice, c.id);
    await svc.moveScene(alice, a.id, { afterId: b.id, beforeId: null }); // b es ahora la última viva
    expect(await outline(alice, project.id)).toEqual([["I", ["b", "a"]], ["II", []]]);
    // Un capítulo nuevo y una escena nueva después de un borrado al final.
    const ch3 = await svc.createChapter(alice, project.id, "III");
    await svc.deleteChapter(alice, ch3.id);
    const ch4 = await svc.createChapter(alice, project.id, "IV");
    expect(ch4.position).toBe(ch3.position); // el borrado no ocupa el sitio
    const e = await svc.createScene(alice, ch1.id, "e");
    expect(await outline(alice, project.id)).toEqual([["I", ["b", "a", "e"]], ["II", []], ["IV", []]]);
    expect(e.position).toBe("a3"); // después de la última viva
  });
});

describe("restaurar", () => {
  it("un capítulo vuelve con las escenas que se borraron con él, no con las borradas antes", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    await svc.deleteScene(alice, b.id);
    await svc.deleteChapter(alice, ch1.id);
    const restored = await svc.restoreChapter(alice, ch1.id);
    expect(restored.sceneIds).toEqual([a.id, c.id]);
    expect(restored.position).toBe(ch1.position);
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "c"]], ["II", []]]);
    // b sigue en la papelera y se restaura por su cuenta, en su sitio.
    const back = await svc.restoreScene(alice, b.id);
    expect(back.position).toBe(b.position);
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "b", "c"]], ["II", []]]);
    // El texto y la versión no se perdieron.
    expect((await svc.getScene(alice, b.id)).version).toBe(1);
  });

  it("una escena suelta vuelve a su sitio con su texto", async () => {
    const { project, a, b } = await seedBook();
    await svc.saveContent(alice, b.id, { content: doc("texto de b"), baseVersion: 1 });
    await svc.deleteScene(alice, b.id);
    const restored = await svc.restoreScene(alice, b.id);
    expect(restored).toEqual({ id: b.id, chapterId: a.chapter_id, position: b.position });
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "b", "c"]], ["II", []]]);
    expect((await svc.getScene(alice, b.id)).content).toEqual(doc("texto de b"));
  });

  it("una escena cuyo capítulo sigue borrado da chapter_deleted, y al restaurar el capítulo ya se puede", async () => {
    const { project, ch1, a, b } = await seedBook();
    await svc.deleteScene(alice, b.id); // borrada antes que el capítulo
    await svc.deleteChapter(alice, ch1.id);
    await expectError(svc.restoreScene(alice, a.id), "chapter_deleted"); // se borró con el capítulo
    await expectError(svc.restoreScene(alice, b.id), "chapter_deleted");
    expect(await outline(alice, project.id)).toEqual([["II", []]]);
    await svc.restoreChapter(alice, ch1.id);
    await svc.restoreScene(alice, b.id);
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "b", "c"]], ["II", []]]);
  });

  it("restaurar algo que no está borrado, ya restaurado, inexistente o fuera de plazo da not_found", async () => {
    const { project, ch1, ch2, a, b } = await seedBook();
    await expectError(svc.restoreScene(alice, a.id), "not_found");
    await expectError(svc.restoreChapter(alice, ch1.id), "not_found");
    await expectError(svc.restoreScene(alice, "00000000-0000-4000-8000-000000000000"), "not_found");
    await svc.deleteScene(alice, a.id);
    await svc.restoreScene(alice, a.id);
    await expectError(svc.restoreScene(alice, a.id), "not_found");
    await svc.deleteChapter(alice, ch2.id);
    await svc.deleteScene(alice, b.id);
    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1);
    await expectError(svc.restoreChapter(alice, ch2.id), "not_found");
    await expectError(svc.restoreScene(alice, b.id), "not_found");
  });

  it("con la posición ocupada por otra escena, queda justo después de la viva anterior", async () => {
    const { project, ch1, a, b, c } = await seedBook();
    const d = await svc.createScene(alice, ch1.id, "d");
    await svc.deleteScene(alice, b.id);
    await svc.moveScene(alice, d.id, { afterId: a.id, beforeId: c.id }); // d ocupa la posición de b
    const restored = await svc.restoreScene(alice, b.id);
    expect(restored.position).not.toBe(b.position);
    // d ocupa ahora la clave de b: la restaurada queda entre a y d.
    expect(restored.position > a.position && restored.position < b.position).toBe(true);
    expect(await outline(alice, project.id)).toEqual([["I", ["a", "b", "d", "c"]], ["II", []]]);
  });

  it("con la posición ocupada y ninguna viva antes, queda la primera", async () => {
    const { project, ch2 } = await seedBook();
    const first = await svc.createScene(alice, ch2.id, "x");
    await svc.deleteScene(alice, first.id);
    const second = await svc.createScene(alice, ch2.id, "y"); // toma la misma clave que x
    expect(second.position).toBe(first.position);
    await svc.restoreScene(alice, first.id);
    expect((await outline(alice, project.id))[1]).toEqual(["II", ["x", "y"]]);
  });

  it("capítulos: con la posición ocupada queda justo después del vivo anterior", async () => {
    const { project, ch1, ch2 } = await seedBook();
    const ch3 = await svc.createChapter(alice, project.id, "III");
    const ch4 = await svc.createChapter(alice, project.id, "IV");
    await svc.deleteChapter(alice, ch2.id);
    await svc.moveChapter(alice, ch4.id, { afterId: ch1.id, beforeId: ch3.id }); // IV ocupa el sitio de II
    const restored = await svc.restoreChapter(alice, ch2.id);
    expect(restored.position).not.toBe(ch2.position);
    expect((await outline(alice, project.id)).map(([t]) => t)).toEqual(["I", "II", "IV", "III"]);
  });

  it("restaurar un capítulo y sus escenas con varios borrados y vivos entre medio mantiene el orden", async () => {
    const { project, ch1, ch2 } = await seedBook();
    await svc.createChapter(alice, project.id, "III");
    await svc.deleteChapter(alice, ch1.id);
    await svc.deleteChapter(alice, ch2.id);
    await svc.restoreChapter(alice, ch2.id);
    await svc.restoreChapter(alice, ch1.id); // en otro orden que el del borrado
    expect((await outline(alice, project.id)).map(([t]) => t)).toEqual(["I", "II", "III"]);
  });
});

describe("papelera", () => {
  it("lista lo borrado del libro: capítulos con sus escenas, y escenas sueltas con su capítulo", async () => {
    const { project, ch1, ch2, b, c } = await seedBook();
    const x = await svc.createScene(alice, ch2.id, "x");
    expect(await svc.listTrash(alice, project.id)).toEqual({ chapters: [], scenes: [] });

    await svc.deleteScene(alice, b.id); // suelta, de un capítulo vivo
    await svc.deleteScene(alice, x.id); // suelta, y su capítulo se borrará después
    const chapterDeleted = await svc.deleteChapter(alice, ch2.id);
    const sceneDeleted = await svc.deleteScene(alice, c.id);

    const trash = await svc.listTrash(alice, project.id);
    expect(trash.chapters).toEqual([
      { id: ch2.id, title: "II", deletedAt: chapterDeleted.deletedAt, restorableUntil: chapterDeleted.restorableUntil, scenes: [] },
    ]);
    // Lo más reciente primero. x se borró antes que su capítulo y no vuelve con él.
    expect(trash.scenes.map((s) => [s.title, s.chapter])).toEqual([
      ["c", { id: ch1.id, title: "I", deleted: false }],
      ["x", { id: ch2.id, title: "II", deleted: true }],
      ["b", { id: ch1.id, title: "I", deleted: false }],
    ]);
    expect(trash.scenes[0]).toMatchObject({ id: c.id, deletedAt: sceneDeleted.deletedAt, restorableUntil: sceneDeleted.restorableUntil });

    await svc.deleteChapter(alice, ch1.id); // c y b siguen siendo sueltas; a se borra con el capítulo
    const after = await svc.listTrash(alice, project.id);
    expect(after.chapters.map((ch) => [ch.title, ch.scenes.map((s) => s.title)])).toEqual([["I", ["a"]], ["II", []]]);
    expect(after.scenes.map((s) => [s.title, s.chapter.deleted])).toEqual([["c", true], ["x", true], ["b", true]]);
  });

  it("lo vencido no aparece, y lo no vencido sí", async () => {
    const { project, ch2, a } = await seedBook();
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch2.id);
    await ageTrash(project.id, TRASH_RETENTION_DAYS - 1); // quedan ~1 día
    const trash = await svc.listTrash(alice, project.id);
    expect(trash.scenes.map((s) => s.title)).toEqual(["a"]);
    expect(trash.chapters.map((c) => c.title)).toEqual(["II"]);
    await ageTrash(project.id, 2); // ya pasaron más de 7 días
    expect(await svc.listTrash(alice, project.id)).toEqual({ chapters: [], scenes: [] });
  });

  it("un libro ajeno o inexistente da not_found", async () => {
    const { project } = await seedBook();
    await expectError(svc.listTrash(bob, project.id), "not_found");
    await expectError(svc.listTrash(alice, "00000000-0000-4000-8000-000000000000"), "not_found");
  });
});

describe("limpieza definitiva", () => {
  it("al vencer el plazo se elimina de verdad, con sus versiones y menciones, al borrar, restaurar o listar", async () => {
    const ent = createEntitySchema.parse({ kind: "character", name: "Ana" });
    const { project, ch1, ch2, a, b } = await seedBook();
    const ana = await ents.createProjectEntity(alice, project.id, ent);
    await svc.saveContent(alice, a.id, { content: mdoc(ana.id), baseVersion: 1 });
    await svc.createManualVersion(alice, a.id);
    await svc.createManualVersion(alice, b.id);
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch2.id);
    expect(await rowCounts(project.id)).toEqual({ chapters: 2, scenes: 3, versions: 3, mentions: 1 });

    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1);
    await expectError(svc.restoreScene(alice, a.id), "not_found"); // la limpieza perezosa corre antes
    // a (con su versión y su mención) y el capítulo II se fueron; b, vivo, sigue con su versión.
    expect(await rowCounts(project.id)).toEqual({ chapters: 1, scenes: 2, versions: 1, mentions: 0 });
    expect(await outline(alice, project.id)).toEqual([["I", ["b", "c"]]]);

    // También al listar la papelera...
    const d = await svc.createScene(alice, ch1.id, "d");
    await svc.deleteScene(alice, d.id);
    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1);
    await svc.listTrash(alice, project.id);
    expect((await rowCounts(project.id)).scenes).toBe(2);
    // ...y al borrar: e se elimina de verdad y b pasa a la papelera (sigue existiendo).
    const e = await svc.createScene(alice, ch1.id, "e");
    await svc.deleteScene(alice, e.id);
    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1);
    await svc.deleteScene(alice, b.id);
    expect((await rowCounts(project.id)).scenes).toBe(2); // b (en la papelera) y c
  });

  it("la condición de plazo filtra por sí sola, aunque la limpieza no haya corrido", async () => {
    const { project, ch2, a } = await seedBook();
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch2.id);
    const window = TRASH_RETENTION_DAYS * 24 * 60 * 60;
    const read = () => withUser(sql, alice, async (tx) => ({
      scene: await repo.getDeletedScene(tx, a.id, window),
      chapter: await repo.getDeletedChapter(tx, ch2.id, window),
      scenes: await repo.listDeletedScenes(tx, project.id, window),
      chapters: await repo.listDeletedChapters(tx, project.id, window),
    }));
    const inside = await read();
    expect(inside.scene).not.toBeNull();
    expect(inside.chapter).not.toBeNull();
    expect(inside.scenes).toHaveLength(1);
    expect(inside.chapters).toHaveLength(1);

    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1); // vencido, y nadie ha llamado a la limpieza
    const expired = await read();
    expect(expired).toEqual({ scene: null, chapter: null, scenes: [], chapters: [] });
    // Las filas siguen ahí: solo la condición de plazo las oculta.
    expect((await rowCounts(project.id)).scenes).toBe(3);
    // Y restaurar a mano tampoco las alcanza.
    await withUser(sql, alice, async (tx) => {
      expect(await repo.restoreSceneRow(tx, a.id, a.position, window)).toBeNull();
      expect(await repo.restoreChapterRow(tx, ch2.id, ch2.position, window)).toBe(false);
    });
  });

  it("lo no vencido no se toca, ni lo de otro usuario", async () => {
    const mine = await seedBook(alice);
    const theirs = await seedBook(bob);
    await svc.deleteScene(alice, mine.a.id);
    await svc.deleteScene(bob, theirs.a.id);
    await svc.deleteChapter(alice, mine.ch2.id);
    await ageTrash(theirs.project.id, TRASH_RETENTION_DAYS + 1); // vencido, pero es de Bob
    await owner`UPDATE sunwriter.chapters SET deleted_at = deleted_at - interval '6 days' WHERE id = ${mine.ch2.id}`;
    await svc.listTrash(alice, mine.project.id); // limpieza de Alice
    expect(await rowCounts(mine.project.id)).toMatchObject({ chapters: 2, scenes: 3 }); // intacto
    expect((await rowCounts(theirs.project.id)).scenes).toBe(3); // lo vencido de Bob sigue ahí
    await svc.listTrash(bob, theirs.project.id); // ahora limpia Bob
    expect((await rowCounts(theirs.project.id)).scenes).toBe(2);
    expect((await svc.listTrash(alice, mine.project.id)).chapters).toHaveLength(1);
  });

  it("purge_expired_trash la puede llamar un cron futuro: devuelve cuántos capítulos y escenas eliminó", async () => {
    const { project, a, ch2 } = await seedBook();
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch2.id);
    await ageTrash(project.id, TRASH_RETENTION_DAYS + 1);
    const [{ n }] = await sql.begin(async (tx) => {
      await tx`SET LOCAL ROLE app_user`;
      await tx`SELECT set_config('app.user_id', ${alice}, true)`;
      return tx<{ n: number }[]>`SELECT sunwriter.purge_expired_trash(make_interval(days => 7)) AS n`;
    });
    expect(n).toBe(2);
  });
});

describe("aislamiento", () => {
  it("Bob no puede borrar, restaurar ni leer lo borrado de Alice", async () => {
    const { project, ch1, ch2, a, b } = await seedBook();
    await svc.deleteScene(alice, a.id);
    await svc.deleteChapter(alice, ch2.id);
    await expectError(svc.deleteScene(bob, b.id), "not_found");
    await expectError(svc.deleteChapter(bob, ch1.id), "not_found");
    await expectError(svc.restoreScene(bob, a.id), "not_found");
    await expectError(svc.restoreChapter(bob, ch2.id), "not_found");
    await expectError(svc.listTrash(bob, project.id), "not_found");
    await expectError(svc.getScene(bob, a.id), "not_found");
    // Y nada cambió para Alice.
    expect((await svc.listTrash(alice, project.id)).chapters.map((c) => c.id)).toEqual([ch2.id]);
    expect(await outline(alice, project.id)).toEqual([["I", ["b", "c"]]]);
  });
});
