import postgres, { type TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createEntityService } from "../entities/service";
import { addProjectEntity, addSeriesEntity } from "../entities/test-fixtures";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesService } from "../series/service";
import { chapterPlanSchema, columnsSchema } from "./schemas";
import { createOutlineService, OutlineError, retryOnDeadlock } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const svc = createOutlineService({ sql });
const books = createManuscriptService({ sql });
const cards = createEntityService({ sql });
const sagas = createSeriesService({ sql });

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`escaleta${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

async function expectError(p: Promise<unknown>, code: OutlineError["code"]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof OutlineError && e.code === code);
}

/** Libro con un capítulo que tiene una escena. */
async function seed(userId = alice) {
  const book = await books.createProject(userId, "Libro");
  const chapter = await books.createChapter(userId, book.id, "Uno", "Llega a la ciudad");
  const scene = await books.createScene(userId, chapter.id, "Puerta");
  return { book, chapter, scene };
}

const outline = (projectId: string, userId = alice) => svc.getOutline(userId, projectId);
const first = async (projectId: string) => (await outline(projectId)).chapters[0];

const setColumns = (projectId: string, baseVersion: number, columns: unknown[], confirmRemoval?: string[]) =>
  svc.updateColumns(alice, projectId, columnsSchema.parse({ baseVersion, columns, confirmRemoval }));
const write = (chapterId: string, body: Record<string, unknown>, userId = alice) =>
  svc.updateChapter(userId, chapterId, chapterPlanSchema.parse(body));

const text = (label: string) => ({ label, type: "text" as const });
const mention = (id: string, label: string) => ({
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id, label } }] }],
});

describe("escaleta: lectura completa", () => {
  it("un libro nuevo no tiene columnas y trae grupos, capítulos en orden y escenas con sinopsis", async () => {
    const { book, chapter, scene } = await seed();
    const second = await books.createChapter(alice, book.id, "Dos");
    await books.updateSceneMeta(alice, scene.id, { synopsis: "Cruza la puerta" });
    await books.moveChapter(alice, second.id, { afterId: null, beforeId: chapter.id });

    const result = await outline(book.id);
    expect(result).toMatchObject({
      project: { id: book.id, title: "Libro", seriesId: null, chapterNumbering: null, withoutScenes: false },
      columns: [], columnsVersion: 1, entities: [],
      groups: [{ builtin: "characters", name: null }],
    });
    expect(result.chapters.map((c) => c.title)).toEqual(["Dos", "Uno"]);
    expect(result.chapters[1]).toMatchObject({
      description: "Llega a la ciudad", storyDate: "", values: {}, plannedEntityIds: [], mentionedEntityIds: [],
      scenes: [{ id: scene.id, title: "Puerta", synopsis: "Cruza la puerta", synopsisVersion: 2 }],
    });
    expect(result.chapters[1].scenes[0]).not.toHaveProperty("content");
  });

  it("lo mencionado sale de las escenas vivas y va aparte de lo planeado", async () => {
    const { book, chapter, scene } = await seed();
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    const bruno = await addProjectEntity(cards, alice, book.id, "Bruno");
    await books.saveContent(alice, scene.id, { content: mention(ana.id, "Ana"), baseVersion: 1 });
    const { version } = await first(book.id);
    await write(chapter.id, { baseVersion: version, entityIds: [bruno.id] });

    expect(await first(book.id)).toMatchObject({ plannedEntityIds: [bruno.id], mentionedEntityIds: [ana.id] });
    await books.deleteScene(alice, scene.id);
    expect(await first(book.id)).toMatchObject({ plannedEntityIds: [bruno.id], mentionedEntityIds: [], scenes: [] });
  });

  it("lo borrado no sale y vuelve con sus datos al restaurarlo", async () => {
    const { book, chapter } = await seed();
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    await setColumns(book.id, 1, [text("Tensión")]);
    const { columns } = await outline(book.id);
    const saved = await write(chapter.id, {
      baseVersion: 1, storyDate: "Tercer día", values: { [columns[0].key]: "Alta" }, entityIds: [ana.id],
    });

    await books.deleteChapter(alice, chapter.id);
    expect((await outline(book.id)).chapters).toEqual([]);
    await expectError(write(chapter.id, { baseVersion: saved.version, storyDate: "x" }), "not_found");
    await books.restoreChapter(alice, chapter.id);
    expect(await first(book.id)).toMatchObject(saved);
  });

  it("lo ajeno no existe", async () => {
    const { book, chapter, scene } = await seed();
    await expectError(svc.getOutline(bob, book.id), "not_found");
    await expectError(svc.updateColumns(bob, book.id, columnsSchema.parse({ baseVersion: 1, columns: [] })), "not_found");
    await expectError(write(chapter.id, { baseVersion: 1, storyDate: "x" }, bob), "not_found");
    await expectError(svc.updateSynopsis(bob, scene.id, { baseVersion: 1, synopsis: "x" }), "not_found");
    expect(await first(book.id)).toMatchObject({ storyDate: "", version: 1, scenes: [{ synopsis: "" }] });
  });
});

describe("escaleta: datos del capítulo", () => {
  it("cambia solo lo que viene; null o vacío borran el valor de una columna", async () => {
    const { book, chapter } = await seed();
    const { columns } = await setColumns(book.id, 1, [text("Tensión"), { label: "Notas", type: "long_text" }]);
    const [a, b] = columns.map((c) => c.key);
    let saved = await write(chapter.id, { baseVersion: 1, values: { [a]: "Alta", [b]: "Larga" } });
    expect(saved).toMatchObject({ description: "Llega a la ciudad", values: { [a]: "Alta", [b]: "Larga" }, version: 2 });
    saved = await write(chapter.id, { baseVersion: 2, description: "  Se va  ", values: { [a]: null, [b]: "  " } });
    expect(saved).toMatchObject({ description: "Se va", values: {}, version: 3 });
    expect((await books.getOutline(alice, book.id)).chapters[0].description).toBe("Se va");
  });

  it("la descripción cambiada desde el editor da conflicto; cambiar el título, no", async () => {
    const { book, chapter } = await seed();
    await books.updateChapter(alice, chapter.id, { title: "Otro", numbered: false });
    await books.updateChapter(alice, chapter.id, { description: "Llega a la ciudad" });
    expect((await first(book.id)).version).toBe(1);
    await books.updateChapter(alice, chapter.id, { description: "Desde el editor" });
    await expect(write(chapter.id, { baseVersion: 1, description: "Desde la escaleta" })).rejects.toMatchObject({
      code: "version_conflict", details: { currentVersion: 2 },
    });
    expect((await first(book.id)).description).toBe("Desde el editor");
  });

  it("una ficha de otro libro, borrada o una columna inexistente no guardan nada", async () => {
    const { book, chapter } = await seed();
    const other = await seed();
    const foreign = await addProjectEntity(cards, alice, other.book.id, "Ajena");
    const own = await addProjectEntity(cards, alice, book.id, "Propia");
    await expectError(write(chapter.id, { baseVersion: 1, storyDate: "x", entityIds: [own.id, foreign.id] }), "invalid_entity");
    await expectError(write(chapter.id, { baseVersion: 1, storyDate: "x", values: { c_nada: null } }), "unknown_column");
    await cards.deleteEntity(alice, own.id);
    await expectError(write(chapter.id, { baseVersion: 1, storyDate: "x", entityIds: [own.id] }), "invalid_entity");
    expect(await first(book.id)).toMatchObject({ storyDate: "", plannedEntityIds: [], version: 1 });
  });

  it("admite fichas de cualquier grupo, y borrar una ficha la quita", async () => {
    const { book, chapter } = await seed();
    const group = await cards.createProjectGroup(alice, book.id, "Objetos");
    const sword = await cards.createProjectEntity(alice, book.id, { name: "Espada", groupId: group.id, typeId: null, extra: {} });
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    const saved = await write(chapter.id, { baseVersion: 1, entityIds: [sword.id.toUpperCase(), ana.id, ana.id] });
    expect(saved.plannedEntityIds).toEqual([ana.id, sword.id]);
    expect(saved.version).toBe(2);
    await cards.deleteEntity(alice, sword.id);
    expect((await first(book.id)).plannedEntityIds).toEqual([ana.id]);
  });

  it("la BD impide planear fichas fuera del libro o de otro usuario", async () => {
    const { chapter } = await seed();
    const other = await seed();
    const theirs = await seed(bob);
    const foreign = await addProjectEntity(cards, alice, other.book.id, "Ajena");
    const bobs = await addProjectEntity(cards, bob, theirs.book.id, "De Bob");
    for (const entityId of [foreign.id, bobs.id]) {
      await expect(withUser(sql, alice, (tx) => tx`
        INSERT INTO sunwriter.chapter_entities (chapter_id, entity_id) VALUES (${chapter.id}, ${entityId})`))
        .rejects.toMatchObject({ code: "23514" });
    }
  });

  it("borrar el libro se lleva lo planeado", async () => {
    const { book, chapter } = await seed();
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    await write(chapter.id, { baseVersion: 1, entityIds: [ana.id] });
    await books.deleteProject(alice, book.id);
    const [{ n }] = await owner<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sunwriter.chapter_entities WHERE chapter_id = ${chapter.id}`;
    expect(n).toBe(0);
  });

  it("dos ediciones a la vez con la misma versión: una guarda y la otra recibe el conflicto", async () => {
    const { book, chapter } = await seed();
    const results = await Promise.allSettled([
      write(chapter.id, { baseVersion: 1, storyDate: "uno" }), write(chapter.id, { baseVersion: 1, storyDate: "dos" }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(results.find((r) => r.status === "rejected")).toMatchObject({ reason: { code: "version_conflict" } });
    expect((await first(book.id)).version).toBe(2);
  });

  it("editar mientras se borra el capítulo no rompe ninguna de las dos", async () => {
    const { book, chapter } = await seed();
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    const [edit, removal] = await Promise.allSettled([
      write(chapter.id, { baseVersion: 1, entityIds: [ana.id] }), books.deleteChapter(alice, chapter.id),
    ]);
    expect(removal.status).toBe("fulfilled");
    if (edit.status === "rejected") expect(edit.reason).toMatchObject({ code: "not_found" });
  });
});

describe("escaleta: columnas", () => {
  it("renombrar, reordenar y cambiar el tipo conservan los valores", async () => {
    const { book, chapter } = await seed();
    const { columns, columnsVersion } = await setColumns(book.id, 1, [text("Uno"), text("Dos")]);
    const [a, b] = columns;
    expect(a.key).toMatch(/^c_[0-9a-f]{10}$/);
    expect(a.key).not.toBe(b.key);
    await write(chapter.id, { baseVersion: 1, values: { [a.key]: "x" } });
    const next = await setColumns(book.id, columnsVersion, [b, { key: a.key, label: "Otro", type: "long_text" }]);
    expect(next.columns).toEqual([b, { key: a.key, label: "Otro", type: "long_text" }]);
    expect(await outline(book.id)).toMatchObject({
      columns: next.columns, columnsVersion: 3, chapters: [{ values: { [a.key]: "x" }, version: 2 }],
    });
  });

  it("versión vieja o key desconocida no cambian nada", async () => {
    const { book } = await seed();
    await setColumns(book.id, 1, [text("Uno")]);
    await expect(setColumns(book.id, 1, [])).rejects.toMatchObject({
      code: "version_conflict", details: { currentVersion: 2 },
    });
    await expectError(setColumns(book.id, 2, [{ key: "c_nada", ...text("x") }]), "unknown_column");
    expect((await outline(book.id)).columns).toHaveLength(1);
  });

  it("quitar una columna vacía no pide confirmación", async () => {
    const { book } = await seed();
    await setColumns(book.id, 1, [text("Uno")]);
    expect(await setColumns(book.id, 2, [])).toEqual({ columns: [], columnsVersion: 3 });
  });

  it("quitar una con contenido exige su key, cuenta la papelera y borra sus valores", async () => {
    const { book, chapter } = await seed();
    const trashed = await books.createChapter(alice, book.id, "Dos");
    const { columns } = await setColumns(book.id, 1, [text("Uno"), text("Dos")]);
    const [a, b] = columns.map((c) => c.key);
    await write(chapter.id, { baseVersion: 1, values: { [a]: "x", [b]: "queda" } });
    await write(trashed.id, { baseVersion: 1, values: { [a]: "y" } });
    await books.deleteChapter(alice, trashed.id);

    await expect(setColumns(book.id, 2, [columns[1]])).rejects.toMatchObject({
      code: "column_not_empty", details: { chapters: 2, columns: [{ key: a, chapters: 2 }] },
    });
    await expectError(setColumns(book.id, 2, [columns[1]], [b]), "column_not_empty");
    expect((await first(book.id)).values).toEqual({ [a]: "x", [b]: "queda" });

    await setColumns(book.id, 2, [columns[1]], [a]);
    expect(await first(book.id)).toMatchObject({ values: { [b]: "queda" }, version: 3 });
    await books.restoreChapter(alice, trashed.id);
    expect((await outline(book.id)).chapters[1].values).toEqual({});
  });

  it("escribir un valor mientras se quita su columna no deja valores huérfanos", async () => {
    const { book, chapter } = await seed();
    const { columns } = await setColumns(book.id, 1, [text("Uno")]);
    const key = columns[0].key;
    await Promise.allSettled([
      write(chapter.id, { baseVersion: 1, values: { [key]: "x" } }), setColumns(book.id, 2, [], [key]),
    ]);
    const result = await outline(book.id);
    const values = result.chapters[0].values;
    // O se guardó antes y quitarla pidió la confirmación ya dada, o llegó después y se rechazó.
    expect(result.columns).toEqual([]);
    expect(values).toEqual({});
  });
});

describe("escaleta: sinopsis", () => {
  it("cada escena tiene su versión y el editor también la sube", async () => {
    const { book, chapter, scene } = await seed();
    const other = await books.createScene(alice, chapter.id, "Otra");
    expect(await svc.updateSynopsis(alice, scene.id, { baseVersion: 1, synopsis: "a" }))
      .toEqual({ id: scene.id, synopsis: "a", synopsisVersion: 2 });
    expect((await svc.updateSynopsis(alice, other.id, { baseVersion: 1, synopsis: "b" })).synopsisVersion).toBe(2);
    await books.updateSceneMeta(alice, scene.id, { title: "Nuevo título" });
    await books.updateSceneMeta(alice, scene.id, { synopsis: "desde fuera" });
    await expect(svc.updateSynopsis(alice, scene.id, { baseVersion: 2, synopsis: "c" })).rejects.toMatchObject({
      code: "version_conflict", details: { currentVersion: 3 },
    });
    expect((await first(book.id)).scenes.map((s) => s.synopsis)).toEqual(["desde fuera", "b"]);
    // La versión del texto es otra: el autoguardado no choca.
    await books.saveContent(alice, scene.id, { content: { type: "doc", content: [] }, baseVersion: 1 });
  });
});

describe("escaleta y sagas", () => {
  it("al entrar se conserva lo planeado; al salir se quitan las fichas de la saga, también en la papelera", async () => {
    const { book, chapter } = await seed();
    const trashed = await books.createChapter(alice, book.id, "Dos");
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    const saga = await sagas.createSeries(alice, "Saga");
    await write(chapter.id, { baseVersion: 1, entityIds: [ana.id] });
    await sagas.addProject(alice, saga.id, book.id);
    const bruno = await addSeriesEntity(cards, alice, saga.id, "Bruno");
    await write(trashed.id, { baseVersion: 1, entityIds: [bruno.id] });
    await books.deleteChapter(alice, trashed.id);

    let result = await outline(book.id);
    expect(result.project.seriesId).toBe(saga.id);
    expect(result.entities.map((e) => e.name)).toEqual(["Ana", "Bruno"]);
    expect(result.chapters[0].plannedEntityIds).toEqual([ana.id]);

    await sagas.removeProject(alice, saga.id, book.id);
    await books.restoreChapter(alice, trashed.id);
    result = await outline(book.id);
    expect(result.entities).toEqual([]);
    expect(result.chapters.map((c) => c.plannedEntityIds)).toEqual([[], []]);
  });
});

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

/** Toma un bloqueo en otra conexión y lo mantiene hasta llamar a lo que devuelve. */
async function block(lock: (tx: TransactionSql) => Promise<unknown>): Promise<() => Promise<unknown>> {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  let taken!: () => void;
  const ready = new Promise<void>((resolve) => (taken = resolve));
  const done = owner.begin(async (tx) => {
    await lock(tx);
    taken();
    await released;
  });
  await Promise.race([ready, done]);
  return () => {
    release();
    return done;
  };
}

// Postgres busca interbloqueos tras esperar `deadlock_timeout` (1 s). Soltar después hace que la víctima sea la
// operación del manuscrito, que no reintenta: si hubiera un ciclo, la prueba lo vería.
const pastDeadlockCheck = () => new Promise((resolve) => setTimeout(resolve, 1200));

describe("escaleta: a la vez que el manuscrito", () => {
  /** `other` se para entre bloquear el capítulo y el libro, y la escaleta escribe el mismo capítulo. */
  async function cross(chapterId: string, unblock: () => Promise<unknown>, other: Promise<unknown>) {
    const otherResult = Promise.allSettled([other]);
    await waitForBlocked(1);
    const edit = Promise.allSettled([write(chapterId, { baseVersion: 1, storyDate: "x" })]);
    await waitForBlocked(2);
    await pastDeadlockCheck();
    await unblock();
    expect([...(await otherResult), ...(await edit)]).toMatchObject([{ status: "fulfilled" }, { status: "fulfilled" }]);
  }

  it("crear una escena en el capítulo no se interbloquea", async () => {
    const { chapter } = await seed();
    const unblock = await block((tx) => tx`LOCK TABLE sunwriter.scenes IN SHARE MODE`);
    await cross(chapter.id, unblock, books.createScene(alice, chapter.id, "Nueva"));
  });

  it("restaurar una escena del capítulo no se interbloquea", async () => {
    const { chapter, scene } = await seed();
    await books.deleteScene(alice, scene.id);
    const unblock = await block((tx) => tx`SELECT 1 FROM sunwriter.scenes WHERE id = ${scene.id} FOR UPDATE`);
    await cross(chapter.id, unblock, books.restoreScene(alice, scene.id));
  });

  it("un libro que se está borrando responde «no encontrado»", async () => {
    const { book, chapter } = await seed();
    const unblock = await block((tx) => tx`DELETE FROM sunwriter.projects WHERE id = ${book.id}`);
    const results = Promise.allSettled([
      write(chapter.id, { baseVersion: 1, storyDate: "x" }), setColumns(book.id, 1, [text("Uno")]),
    ]);
    await waitForBlocked(2);
    await unblock();
    expect(await results).toMatchObject([{ reason: { code: "not_found" } }, { reason: { code: "not_found" } }]);
  });

  it("guardar fichas mientras se borra el libro no hace fallar el borrado", async () => {
    const { book, chapter } = await seed();
    const ana = await addProjectEntity(cards, alice, book.id, "Ana");
    const later = await books.createChapter(alice, book.id, "Dos");
    // Para el borrado con el primer capítulo ya tomado y sin haber llegado a las fichas.
    const unblock = await block((tx) => tx`SELECT 1 FROM sunwriter.chapters WHERE id = ${later.id} FOR UPDATE`);
    const removal = Promise.allSettled([books.deleteProject(alice, book.id)]);
    await waitForBlocked(1);
    const edit = Promise.allSettled([write(chapter.id, { baseVersion: 1, entityIds: [ana.id] })]);
    await waitForBlocked(2);
    await pastDeadlockCheck();
    await unblock();
    expect(await removal).toMatchObject([{ status: "fulfilled" }]);
    expect(await edit).toMatchObject([{ reason: { code: "not_found" } }]);
  });

  it("salir de la saga espera a la edición en curso y quita lo que guardó", async () => {
    const { book, chapter } = await seed();
    const saga = await sagas.createSeries(alice, "Saga");
    await sagas.addProject(alice, saga.id, book.id);
    const bruno = await addSeriesEntity(cards, alice, saga.id, "Bruno");
    const unblock = await block((tx) => tx`SELECT 1 FROM sunwriter.chapters WHERE id = ${chapter.id} FOR UPDATE`);
    const edit = write(chapter.id, { baseVersion: 1, entityIds: [bruno.id] });
    await waitForBlocked(1);
    const leave = sagas.removeProject(alice, saga.id, book.id);
    await waitForBlocked(2);
    await unblock();
    await Promise.all([edit, leave]);
    expect((await first(book.id)).plannedEntityIds).toEqual([]);
  });

  it("escribir mientras se quita la columna espera y recibe que ya no existe", async () => {
    const { book, chapter } = await seed();
    const other = await books.createChapter(alice, book.id, "Dos");
    const { columns } = await setColumns(book.id, 1, [text("Uno")]);
    const key = columns[0].key;
    await write(chapter.id, { baseVersion: 1, values: { [key]: "x" } });
    // Para la retirada a medias, con el capítulo que tiene valor tomado.
    const unblock = await block((tx) => tx`SELECT 1 FROM sunwriter.chapters WHERE id = ${chapter.id} FOR UPDATE`);
    const removal = setColumns(book.id, 2, [], [key]);
    await waitForBlocked(1);
    const edit = Promise.allSettled([write(other.id, { baseVersion: 1, values: { [key]: "y" } })]);
    await waitForBlocked(2);
    await unblock();
    await removal;
    expect(await edit).toMatchObject([{ reason: { code: "unknown_column" } }]);
    expect((await outline(book.id)).chapters.map((c) => c.values)).toEqual([{}, {}]);
  });

  it("quitar la columna mientras se escribe espera y pide confirmar lo recién escrito", async () => {
    const { book, chapter } = await seed();
    const { columns } = await setColumns(book.id, 1, [text("Uno")]);
    const key = columns[0].key;
    const unblock = await block((tx) => tx`SELECT 1 FROM sunwriter.chapters WHERE id = ${chapter.id} FOR UPDATE`);
    const edit = write(chapter.id, { baseVersion: 1, values: { [key]: "x" } });
    await waitForBlocked(1);
    const removal = Promise.allSettled([setColumns(book.id, 2, [])]);
    await waitForBlocked(2);
    await unblock();
    await edit;
    expect(await removal).toMatchObject([{ reason: { code: "column_not_empty" } }]);
    expect((await first(book.id)).values).toEqual({ [key]: "x" });
  });
});

describe("retryOnDeadlock", () => {
  const deadlock = Object.assign(new Error("interbloqueo"), { code: "40P01" });

  it("repite tras un interbloqueo y no repite otros errores ni sin fin", async () => {
    let calls = 0;
    expect(await retryOnDeadlock(async () => (++calls < 2 ? Promise.reject(deadlock) : "ok"))).toBe("ok");
    expect(calls).toBe(2);
    calls = 0;
    await expect(retryOnDeadlock(async () => { calls++; throw deadlock; })).rejects.toBe(deadlock);
    expect(calls).toBe(3);
    calls = 0;
    await expect(retryOnDeadlock(async () => { calls++; throw new Error("otro"); })).rejects.toThrow("otro");
    expect(calls).toBe(1);
  });
});
