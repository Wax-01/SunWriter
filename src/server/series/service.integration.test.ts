import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createEntitySchema, updateTemplateSchema } from "../entities/schemas";
import { createEntityService, EntityError } from "../entities/service";
import { addProjectEntity, addSeriesEntity } from "../entities/test-fixtures";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesService, SeriesError, type SeriesService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`sagas${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

async function expectError(p: Promise<unknown>, code: SeriesError["code"]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof SeriesError && e.code === code);
}

const svc: SeriesService = createSeriesService({ sql });
const books = createManuscriptService({ sql });
const MISSING = "00000000-0000-4000-8000-000000000000";

let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

const newBook = (title = "Libro", userId = alice) => books.createProject(userId, title);

/** Saga con los libros "a", "b", "c" agregados en ese orden. */
async function seedSaga(userId = alice) {
  const series = await svc.createSeries(userId, "Saga");
  const [a, b, c] = [await newBook("a", userId), await newBook("b", userId), await newBook("c", userId)];
  for (const p of [a, b, c]) await svc.addProject(userId, series.id, p.id);
  return { series, a, b, c };
}

const titles = async (seriesId: string) => (await svc.getSeries(alice, seriesId)).projects.map((p) => p.title);

/** Saga y posición del libro leídas directamente de la BD (como el propio usuario). */
async function row(projectId: string, userId = alice) {
  return withUser(sql, userId, async (tx) => {
    const [r] = await tx<{ series_id: string | null; series_position: string | null; updated_at: string }[]>`
      SELECT series_id, series_position, updated_at::text AS updated_at FROM sunwriter.projects WHERE id = ${projectId}`;
    return r;
  });
}

/** updated_at de la saga como texto: conserva los microsegundos, que Date perdería. */
async function seriesUpdatedAt(seriesId: string) {
  return withUser(sql, alice, async (tx) => {
    const [r] = await tx<{ updated_at: string }[]>`
      SELECT updated_at::text AS updated_at FROM sunwriter.series WHERE id = ${seriesId}`;
    return r.updated_at;
  });
}

/** Compara en SQL. El ::text evita que el driver convierta el parámetro a Date y recorte a milisegundos. */
async function expectLater(later: string, earlier: string) {
  const [r] = await sql<{ ok: boolean }[]>`SELECT ${later}::text::timestamptz > ${earlier}::text::timestamptz AS ok`;
  expect(r.ok, `${later} > ${earlier}`).toBe(true);
}

/** Espera a que haya `n` consultas paradas en un bloqueo: así el orden de la prueba no depende del azar. */
async function waitForBlocked(n: number, statement = "%") {
  for (let i = 0; i < 200; i++) {
    const [{ count }] = await owner<{ count: number }[]>`
      SELECT count(*)::int AS count FROM pg_stat_activity
      WHERE datname = current_database() AND wait_event_type = 'Lock' AND query ILIKE ${statement}`;
    if (count >= n) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`No llegaron a esperar ${n} consultas`);
}

describe("sagas: crear, listar, renombrar y borrar", () => {
  it("crear, permitir nombres repetidos, renombrar y borrar", async () => {
    const one = await svc.createSeries(alice, "Crónicas");
    const two = await svc.createSeries(alice, "Crónicas");
    expect(one).toMatchObject({ name: "Crónicas", project_count: 0 });
    expect(two.id).not.toBe(one.id);
    expect(await svc.renameSeries(alice, one.id, "Anales")).toMatchObject({ id: one.id, name: "Anales" });
    await svc.deleteSeries(alice, one.id);
    await expectError(svc.getSeries(alice, one.id), "not_found");
  });

  it("borrar o renombrar una saga inexistente: not_found", async () => {
    await expectError(svc.renameSeries(alice, MISSING, "x"), "not_found");
    await expectError(svc.deleteSeries(alice, MISSING), "not_found");
  });

  it("se listan por fecha de creación, con su número de libros", async () => {
    const user = await createUser();
    const first = await svc.createSeries(user, "Z primera");
    const second = await svc.createSeries(user, "A segunda");
    const p = await newBook("uno", user);
    const q = await newBook("dos", user);
    await svc.addProject(user, first.id, p.id);
    await svc.addProject(user, first.id, q.id);
    await svc.renameSeries(user, first.id, "Z renombrada"); // modificar no cambia el orden

    const list = await svc.listSeries(user);
    expect(list.map((s) => [s.id, s.project_count])).toEqual([[first.id, 2], [second.id, 0]]);

    await svc.removeProject(user, first.id, p.id);
    expect((await svc.listSeries(user))[0].project_count).toBe(1);
  });
});

describe("libros en una saga", () => {
  it("se agregan al final y ver la saga los devuelve en orden", async () => {
    const { series } = await seedSaga();
    expect(await titles(series.id)).toEqual(["a", "b", "c"]);
    expect((await svc.getSeries(alice, series.id)).series.project_count).toBe(3);
  });

  it("agregar otra vez a la misma saga no cambia nada", async () => {
    const { series, a } = await seedSaga();
    const before = await row(a.id);
    const again = await svc.addProject(alice, series.id, a.id);
    expect(again).toMatchObject({ created: false, project: { id: a.id, series_position: before.series_position } });
    expect(await titles(series.id)).toEqual(["a", "b", "c"]);
  });

  it("libro o saga inexistentes: not_found", async () => {
    const { series, a } = await seedSaga();
    await expectError(svc.addProject(alice, series.id, MISSING), "not_found");
    await expectError(svc.addProject(alice, MISSING, a.id), "not_found");
    await expectError(svc.removeProject(alice, MISSING, a.id), "not_found");
    await expectError(svc.moveProject(alice, MISSING, a.id, { afterId: null, beforeId: null }), "not_found");
  });

  it("sacar un libro lo deja sin saga ni posición, y puede entrar en otra", async () => {
    const { series, b } = await seedSaga();
    await svc.removeProject(alice, series.id, b.id);
    expect(await row(b.id)).toMatchObject({ series_id: null, series_position: null });
    expect(await titles(series.id)).toEqual(["a", "c"]);
    await expectError(svc.removeProject(alice, series.id, b.id), "not_found");

    const other = await svc.createSeries(alice, "Otra");
    expect((await svc.addProject(alice, other.id, b.id)).created).toBe(true);
  });

  it("acepta los ids en mayúsculas", async () => {
    const { series, a, b, c } = await seedSaga();
    expect((await svc.addProject(alice, series.id.toUpperCase(), a.id)).created).toBe(false);
    await svc.moveProject(alice, series.id.toUpperCase(), a.id.toUpperCase(), { afterId: b.id, beforeId: c.id });
    expect(await titles(series.id)).toEqual(["b", "a", "c"]);
  });
});

describe("ordenar", () => {
  it("al principio, en medio y al final, cambiando solo la posición del libro movido", async () => {
    const { series, a, b, c } = await seedSaga();
    const positions = async () => Object.fromEntries(
      (await svc.getSeries(alice, series.id)).projects.map((p) => [p.title, p.series_position]),
    );
    const start = await positions();

    const moved = await svc.moveProject(alice, series.id, c.id, { afterId: null, beforeId: a.id });
    expect(moved).toMatchObject({ id: c.id, seriesId: series.id });
    expect(await titles(series.id)).toEqual(["c", "a", "b"]);
    expect(await positions()).toEqual({ ...start, c: moved.position });

    await svc.moveProject(alice, series.id, c.id, { afterId: a.id, beforeId: b.id });
    expect(await titles(series.id)).toEqual(["a", "c", "b"]);

    await svc.moveProject(alice, series.id, a.id, { afterId: b.id, beforeId: null });
    expect(await titles(series.id)).toEqual(["c", "b", "a"]);
  });

  it("vecinos que ya no son contiguos o extremos: stale_move y el orden no cambia", async () => {
    const { series, a, b } = await seedSaga();
    const move = (afterId: string | null, beforeId: string | null) =>
      svc.moveProject(alice, series.id, a.id, { afterId, beforeId });
    const unchanged = async (expected: string[]) => expect(await titles(series.id)).toEqual(expected);

    await expectError(move(b.id, null), "stale_move"); // b ya no es el último
    await unchanged(["a", "b", "c"]);

    const d = await newBook("d");
    await svc.addProject(alice, series.id, d.id);
    await expectError(move(b.id, d.id), "stale_move"); // c está en medio
    await expectError(move(null, d.id), "stale_move"); // d no es el primero
    await unchanged(["a", "b", "c", "d"]);
  });

  it("movimientos inválidos o desactualizados", async () => {
    const { series, a, b, c } = await seedSaga();
    const { a: elsewhere } = await seedSaga();
    const loose = await newBook("suelto");
    const move = (afterId: string | null, beforeId: string | null) =>
      svc.moveProject(alice, series.id, a.id, { afterId, beforeId });

    await expectError(move(null, null), "invalid_move");
    await expectError(move(a.id, null), "invalid_move");
    await expectError(move(elsewhere.id, null), "invalid_move");
    await expectError(move(null, loose.id), "invalid_move");
    await expectError(move(MISSING, null), "invalid_move");
    await expectError(move(c.id, b.id), "stale_move");
    await expectError(svc.moveProject(alice, series.id, loose.id, { afterId: a.id, beforeId: null }), "not_found");
    await expectError(svc.moveProject(alice, series.id, elsewhere.id, { afterId: a.id, beforeId: null }), "not_found");
    expect(await titles(series.id)).toEqual(["a", "b", "c"]);
  });
});

describe("garantías de la BD (migración 0004)", () => {
  it("borrar la saga deja sus libros sueltos, sin posición y sin borrarlos", async () => {
    const { series, a, b, c } = await seedSaga();
    const before = await Promise.all([a, b, c].map((p) => row(p.id)));
    await svc.deleteSeries(alice, series.id);
    const after = await Promise.all([a, b, c].map((p) => row(p.id)));
    expect(after).toEqual(before.map((r) => ({ series_id: null, series_position: null, updated_at: r.updated_at })));
  });

  it("el CHECK rechaza saga sin posición", async () => {
    const series = await svc.createSeries(alice, "Check");
    const p = await newBook();
    await expect(withUser(sql, alice, async (tx) => {
      await tx`UPDATE sunwriter.projects SET series_id = ${series.id} WHERE id = ${p.id}`;
    })).rejects.toMatchObject({ constraint_name: "projects_series_position_check" });
  });

  it("el CHECK rechaza posición sin saga (al insertar; al actualizar, el trigger la vacía)", async () => {
    await expect(withUser(sql, alice, async (tx) => {
      await tx`INSERT INTO sunwriter.projects (title, series_position) VALUES ('x', 'a0')`;
    })).rejects.toMatchObject({ constraint_name: "projects_series_position_check" });

    const p = await newBook();
    await withUser(sql, alice, async (tx) => {
      await tx`UPDATE sunwriter.projects SET series_position = 'a0' WHERE id = ${p.id}`;
    });
    expect(await row(p.id)).toMatchObject({ series_id: null, series_position: null });
  });

  it("el UNIQUE rechaza dos libros con la misma posición en una saga", async () => {
    const { a, b } = await seedSaga();
    const { series_position } = await row(a.id);
    await expect(withUser(sql, alice, async (tx) => {
      await tx`UPDATE sunwriter.projects SET series_position = ${series_position} WHERE id = ${b.id}`;
    })).rejects.toMatchObject({ constraint_name: "projects_series_id_position_key" });
  });

  it("agregar, mover y sacar actualizan la saga y no el libro", async () => {
    const series = await svc.createSeries(alice, "Fechas");
    const p = await newBook("p");
    const q = await newBook("q");
    await svc.addProject(alice, series.id, q.id);
    const bookDate = (await row(p.id)).updated_at;

    let last = await seriesUpdatedAt(series.id);
    for (const change of [
      () => svc.addProject(alice, series.id, p.id),
      () => svc.moveProject(alice, series.id, p.id, { afterId: null, beforeId: q.id }),
      () => svc.removeProject(alice, series.id, p.id),
    ]) {
      await change();
      const now = await seriesUpdatedAt(series.id);
      await expectLater(now, last);
      last = now;
      expect((await row(p.id)).updated_at).toEqual(bookDate);
    }
  });

  it("renombrar el libro o escribir en él sí cambia su fecha, también dentro de una saga", async () => {
    const { a } = await seedSaga();
    const date = async () => (await row(a.id)).updated_at;

    const initial = await date();
    await books.renameProject(alice, a.id, "Nuevo título");
    const renamed = await date();
    await expectLater(renamed, initial);

    await books.createChapter(alice, a.id, "I"); // touchProject: solo cambia updated_at
    await expectLater(await date(), renamed);
  });
});

describe("concurrencia", () => {
  it("libros agregados a la vez quedan con posiciones distintas", async () => {
    const series = await svc.createSeries(alice, "A la vez");
    const projects = await Promise.all(Array.from({ length: 6 }, (_, i) => newBook(`n${i}`)));
    await Promise.all(projects.map((p) => svc.addProject(alice, series.id, p.id)));
    const { projects: inSeries } = await svc.getSeries(alice, series.id);
    expect(new Set(inSeries.map((p) => p.series_position)).size).toBe(6);
  });

  it("el mismo libro a dos sagas a la vez: entra en una y la otra recibe already_in_series", async () => {
    for (let i = 0; i < 5; i++) {
      const one = await svc.createSeries(alice, "Una");
      const two = await svc.createSeries(alice, "Dos");
      const p = await newBook();
      const results = await Promise.allSettled([svc.addProject(alice, one.id, p.id), svc.addProject(alice, two.id, p.id)]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toMatchObject({ code: "already_in_series" });
    }
  });
});

describe("menciones al meter y sacar libros", () => {
  const ents = createEntityService({ sql });
  const mdoc = (...ids: string[]) => ({
    type: "doc",
    content: [{ type: "paragraph", content: ids.map((id) => ({ type: "mention", attrs: { id, label: "X" } })) }],
  });
  const rows = (sceneId: string) =>
    withUser(sql, alice, async (tx) =>
      (await tx<{ entity_id: string }[]>`SELECT entity_id FROM sunwriter.scene_entities WHERE scene_id = ${sceneId}`)
        .map((r) => r.entity_id).sort());
  const sorted = (...ids: string[]) => [...ids].sort();

  /** Libro que entra en una saga, con una escena que menciona una ficha que ya era de la saga y una suya. */
  async function seed() {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    const chapter = await books.createChapter(alice, book.id, "I");
    const scene = await books.createScene(alice, chapter.id, "escena");
    const bookEnt = await addProjectEntity(ents, alice, book.id, "Del libro");
    await svc.addProject(alice, series.id, book.id);
    const sagaEnt = await addSeriesEntity(ents, alice, series.id, "De la saga");
    const content = mdoc(sagaEnt.id, bookEnt.id);
    await books.saveContent(alice, scene.id, { content, baseVersion: 1 });
    return { series, book, scene, sagaEnt, bookEnt, content };
  }

  it("sacar el libro deja sus menciones sin fila (las fichas se quedan) y no toca el contenido; volver las restaura", async () => {
    const { series, book, scene, sagaEnt, bookEnt, content } = await seed();
    expect(await rows(scene.id)).toEqual(sorted(sagaEnt.id, bookEnt.id));

    await svc.removeProject(alice, series.id, book.id);
    expect(await rows(scene.id)).toEqual([]);
    expect(await ents.listProjectEntities(alice, book.id)).toEqual([]);
    expect(await ents.listSeriesEntities(alice, series.id)).toHaveLength(2);
    expect((await books.getScene(alice, scene.id)).content).toEqual(content);

    await svc.addProject(alice, series.id, book.id);
    expect(await rows(scene.id)).toEqual(sorted(sagaEnt.id, bookEnt.id)); // sin volver a guardar la escena
  });

  it("meterlo en otra saga no recupera las menciones a la saga anterior", async () => {
    const { series, book, scene } = await seed();
    await svc.removeProject(alice, series.id, book.id);
    const other = await svc.createSeries(alice, "Otra");
    await svc.addProject(alice, other.id, book.id);
    expect(await rows(scene.id)).toEqual([]);
  });

  it("agregar un libro que ya está en la saga (idempotente) no cambia nada", async () => {
    const { series, book, scene, sagaEnt, bookEnt } = await seed();
    // Se quita a mano una fila: si el caso idempotente re-sincronizara, volvería.
    await withUser(sql, alice, (tx) => tx`DELETE FROM sunwriter.scene_entities WHERE scene_id = ${scene.id} AND entity_id = ${sagaEnt.id}`);
    expect(await svc.addProject(alice, series.id, book.id)).toMatchObject({ created: false });
    expect(await rows(scene.id)).toEqual([bookEnt.id]);
  });
});

describe("texto y apariciones al entrar en una saga", () => {
  const ents = createEntityService({ sql });
  const mdoc = (...ids: string[]) => ({
    type: "doc",
    content: [{ type: "paragraph", content: ids.map((id) => ({ type: "mention", attrs: { id, label: "VIEJO" } })) }],
  });
  const sceneRow = async (id: string) => (await owner<{ content_text: string; version: number; updated_at: Date }[]>`
    SELECT content_text, version, updated_at FROM sunwriter.scenes WHERE id = ${id}`)[0];
  const mentioned = async (sceneId: string) => (await owner<{ entity_id: string }[]>`
    SELECT entity_id FROM sunwriter.scene_entities WHERE scene_id = ${sceneId}`).map((r) => r.entity_id);
  const rename = async (id: string, name: string) => ents.updateEntity(
    alice, id, { baseVersion: (await ents.getEntity(alice, id)).version, name });
  async function newScene(projectId: string, ...ids: string[]) {
    const chapter = await books.createChapter(alice, projectId, "c");
    const scene = await books.createScene(alice, chapter.id, "s");
    await books.saveContent(alice, scene.id, { content: mdoc(...ids), baseVersion: 1 });
    return scene.id;
  }

  it("salir, renombrar y volver: el texto queda con el nombre actual, sin tocar version ni fecha", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook();
    const ana = await addProjectEntity(ents, alice, book.id, "Ana");
    const scene = await newScene(book.id, ana.id);
    await svc.addProject(alice, series.id, book.id);
    await svc.removeProject(alice, series.id, book.id);
    await rename(ana.id, "Zoe");
    const before = await sceneRow(scene);
    expect(before.content_text).toBe("Ana");

    await svc.addProject(alice, series.id, book.id);
    expect(await sceneRow(scene)).toEqual({ ...before, content_text: "Zoe" });
    expect(await mentioned(scene)).toEqual([ana.id]);
  });

  it("una mención pegada en otro libro de la saga pasa a contar, también al renombrar", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const [first, second] = [await newBook(), await newBook()];
    await svc.addProject(alice, series.id, first.id);
    const ana = await addProjectEntity(ents, alice, second.id, "Ana");
    const pasted = await newScene(first.id, ana.id);
    const shouted = await newScene(first.id, ana.id.toUpperCase());
    expect(await mentioned(pasted)).toEqual([]);
    await owner`UPDATE sunwriter.scenes SET content_text = 'VIEJO' WHERE id = ${pasted}`;

    await svc.addProject(alice, series.id, second.id);
    expect(await mentioned(pasted)).toEqual([ana.id]);
    expect((await sceneRow(pasted)).content_text).toBe("Ana");
    expect(await mentioned(shouted)).toEqual([ana.id]);
    const appearances = (await ents.listEntityScenes(alice, ana.id)).books;
    expect(appearances.map((b) => b.id)).toEqual([first.id]);
    await rename(ana.id, "Zoe");
    expect((await sceneRow(pasted)).content_text).toBe("Zoe");
  });

  it("no se interbloquea con un guardado que tiene la escena y va a marcar el libro", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook();
    const scene = await newScene(book.id);
    let joining!: Promise<unknown>;
    // Como el autoguardado: primero la escena y después el libro.
    await owner.begin(async (tx) => {
      await tx`SELECT id FROM sunwriter.scenes WHERE id = ${scene} FOR NO KEY UPDATE`;
      joining = svc.addProject(alice, series.id, book.id);
      joining.catch(() => {});
      await waitForBlocked(1);
      await tx`UPDATE sunwriter.projects SET updated_at = now() WHERE id = ${book.id}`;
    });
    await joining;
    expect((await row(book.id)).series_id).toBe(series.id);
  });

  it("una escena creada y guardada mientras el libro entra no se interbloquea", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const [other, book] = [await newBook(), await newBook()];
    await svc.addProject(alice, series.id, other.id);
    const eva = await addProjectEntity(ents, alice, other.id, "Eva");
    await addProjectEntity(ents, alice, book.id, "Ana");
    await newScene(book.id, eva.id);
    const chapter = await books.createChapter(alice, book.id, "nuevo");

    let joining!: Promise<unknown>;
    let saving!: Promise<unknown>;
    // Retener la ficha de la saga para la entrada cuando ya tiene el libro, al sincronizar las apariciones.
    await owner.begin(async (holder) => {
      await holder`SELECT id FROM sunwriter.entities WHERE id = ${eva.id} FOR UPDATE`;
      let sceneId = "";
      // Como createScene: la escena se crea y marca el libro mientras la entrada ya ha bloqueado las demás.
      await owner.begin(async (tx) => {
        [{ id: sceneId }] = await tx<{ id: string }[]>`
          INSERT INTO sunwriter.scenes (owner_id, project_id, chapter_id, title, position)
          VALUES (${alice}, ${book.id}, ${chapter.id}, 'nueva', 'a0') RETURNING id`;
        await tx`UPDATE sunwriter.projects SET updated_at = now() WHERE id = ${book.id}`;
        joining = svc.addProject(alice, series.id, book.id);
        joining.catch(() => {});
        await waitForBlocked(1);
      });
      await waitForBlocked(1, "%FOR KEY SHARE%");
      saving = books.saveContent(alice, sceneId, { content: mdoc(), baseVersion: 1 });
      saving.catch(() => {});
      await waitForBlocked(2);
    });
    await Promise.all([joining, saving]);
  });

  it("borrar un libro mientras entra en una saga no se interbloquea", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook();
    // La ficha que el borrado alcanza primero tiene que ser la última que bloquea la entrada (por id).
    const first = await addProjectEntity(ents, alice, book.id, "primera");
    let low = first.id;
    while (low >= first.id) low = (await addProjectEntity(ents, alice, book.id, "otra")).id;

    let deleting!: Promise<unknown>;
    let joining!: Promise<unknown>;
    await owner.begin(async (tx) => {
      await tx`SELECT id FROM sunwriter.entities WHERE id = ${first.id} FOR UPDATE`;
      deleting = books.deleteProject(alice, book.id);
      deleting.catch(() => {});
      await waitForBlocked(1);
      joining = svc.addProject(alice, series.id, book.id);
      joining.catch(() => {});
      await waitForBlocked(2);
    });
    await deleting;
    await expect(joining).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("grupos y fichas al cambiar de saga", () => {
  const ents = createEntityService({ sql });
  type Field = { key: string; label: string | null; type: "text" | "long_text" };

  async function addFields(target: { id: string; version: number; fields: Field[] }, labels: string[], kind: "Group" | "Type") {
    const update = kind === "Group" ? ents.updateGroup : ents.updateType;
    const fields = [
      ...target.fields.map(({ key, label, type }) => ({ key, label, type })),
      ...labels.map((label) => ({ label, type: "text" })),
    ];
    const saved = await update(alice, target.id, updateTemplateSchema.parse({ baseVersion: target.version, fields }));
    return { saved, keys: saved.fields.slice(target.fields.length).map((f) => f.key) };
  }
  const add = (projectId: string, name: string, groupId: string, extra: Record<string, string> = {}, typeId?: string) =>
    ents.createProjectEntity(alice, projectId, createEntitySchema.parse({ name, groupId, typeId, extra }));

  it("al entrar, los grupos, tipos y campos de igual nombre se unen y ningún valor se pierde", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");

    // En la saga: Personajes (renombrado el campo edad no), tipo "Héroe" con "Arco"; grupo "Objetos".
    const [sagaPeople] = await ents.listSeriesGroups(alice, series.id);
    const sagaHero = await ents.createType(alice, sagaPeople.id, "Héroe");
    const { keys: [sagaArc] } = await addFields(sagaHero, ["Arco"], "Type");
    const { saved: sagaWithNick, keys: [sagaNick] } = await addFields(sagaPeople, ["Apodo"], "Group");
    const sagaThings = await ents.createSeriesGroup(alice, series.id, "Objetos");
    const sagaAge = sagaWithNick.fields[0].key;
    const eva = await ents.createSeriesEntity(alice, series.id,
      createEntitySchema.parse({ name: "Eva", groupId: sagaPeople.id, extra: { [sagaNick]: "Evi" } }));

    // En el libro: lo mismo con otra escritura, más un campo, un tipo y un grupo que la saga no tiene.
    const [people] = await ents.listProjectGroups(alice, book.id);
    const age = people.fields[0].key;
    const hero = await ents.createType(alice, people.id, "héroe");
    const { keys: [arc, wound] } = await addFields(hero, ["arco", "Herida"], "Type");
    const villain = await ents.createType(alice, people.id, "Villano");
    const { keys: [nick, fear] } = await addFields(people, ["apodo", "Miedo"], "Group");
    const things = await ents.createProjectGroup(alice, book.id, "OBJETOS");
    const boats = await ents.createProjectGroup(alice, book.id, "Naves");
    const ana = await add(book.id, "Eva", people.id,
      { [age]: "30", [nick]: "Anita", [arc]: "crecer", [wound]: "vieja", [fear]: "mar" }, hero.id);
    const bad = await add(book.id, "Malo", people.id, {}, villain.id);
    const ring = await add(book.id, "Anillo", things.id);
    const ship = await add(book.id, "Nave", boats.id);

    await svc.addProject(alice, series.id, book.id);

    const groups = await ents.listProjectGroups(alice, book.id);
    expect(groups.map((g) => g.name ?? g.builtin)).toEqual(["characters", "Objetos", "Naves"]);
    expect(groups.map((g) => g.id)).toEqual([sagaPeople.id, sagaThings.id, boats.id]);
    expect(groups[0].fields.map((f) => f.label ?? f.builtin))
      .toEqual(["age", "appearance", "personality", "origin", "Apodo", "Miedo"]);
    expect(groups[0].types.map((t) => [t.name, t.fields.map((f) => f.label)]))
      .toEqual([["Héroe", ["Arco", "Herida"]], ["Villano", []]]);

    const moved = await ents.getEntity(alice, ana.id);
    expect(moved).toMatchObject({
      series_id: series.id, project_id: null, group_id: sagaPeople.id, type_id: sagaHero.id, surplus: [], version: 2,
    });
    expect(moved.extra).toEqual({
      [sagaAge]: "30", [sagaNick]: "Anita", [sagaArc]: "crecer", [wound]: "vieja", [fear]: "mar",
    });
    expect(await ents.getEntity(alice, bad.id)).toMatchObject({ type_id: groups[0].types[1].id });
    expect(await ents.getEntity(alice, ring.id)).toMatchObject({ group_id: sagaThings.id, series_id: series.id });
    expect(await ents.getEntity(alice, ship.id)).toMatchObject({ group_id: boats.id, series_id: series.id });
    // Dos fichas con el mismo nombre no se funden.
    expect((await ents.listSeriesEntities(alice, series.id)).filter((e) => e.name === "Eva").map((e) => e.id).sort())
      .toEqual([ana.id, eva.id].sort());
  });

  it("al entrar, campos repetidos y valor en los dos lados: ninguno pisa a otro", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    const [theirs] = await ents.listSeriesGroups(alice, series.id);
    const [own] = await ents.listProjectGroups(alice, book.id);
    const field = (key: string, label: string) => ({ key, label, type: "text" });
    // Dos campos de igual nombre solo pueden venir de datos heredados: la API ya no los crea.
    const setFields = (id: string, fields: object[]) =>
      owner`UPDATE sunwriter.entity_groups SET fields = ${owner.json(fields as never)} WHERE id = ${id}`;
    await setFields(theirs.id, [field("f_saga000000", "OFICIO")]);
    await setFields(own.id, [field("f_libro00001", "Oficio"), field("f_libro00002", "oficio ")]);
    const ana = await add(book.id, "Ana", own.id, { f_libro00001: "uno", f_libro00002: "dos" });
    const eva = await add(book.id, "Eva", own.id, { f_libro00001: "del libro" });
    await owner`UPDATE sunwriter.entities SET extra = extra || '{"f_saga000000": "ya estaba"}' WHERE id = ${eva.id}`;

    await svc.addProject(alice, series.id, book.id);

    const [merged] = await ents.listSeriesGroups(alice, series.id);
    expect(merged.fields.map((f) => f.key)).toEqual(["f_saga000000", "f_libro00002"]);
    expect((await ents.getEntity(alice, ana.id)).extra).toEqual({ f_saga000000: "uno", f_libro00002: "dos" });
    const kept = await ents.getEntity(alice, eva.id);
    expect(kept.extra).toEqual({ f_saga000000: "ya estaba", f_libro00001: "del libro" });
    expect(kept.surplus).toEqual([{ key: "f_libro00001", label: "Oficio", builtin: null, type: "text" }]);
  });

  it("al entrar, İ e i son el mismo nombre, como en la BD: grupos y tipos se unen", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    const own = await ents.createProjectGroup(alice, book.id, "İ");
    const theirs = await ents.createSeriesGroup(alice, series.id, "i");
    await ents.createType(alice, own.id, "İ");
    await ents.createType(alice, theirs.id, "i");

    await svc.addProject(alice, series.id, book.id);

    const merged = (await ents.listSeriesGroups(alice, series.id)).filter((g) => g.name === "i");
    expect(merged.map((g) => g.types.map((t) => t.name))).toEqual([["i"]]);
    expect(await ents.listSeriesGroups(alice, series.id)).toHaveLength(2);
  });

  it("si la BD ve repetido un nombre al entrar, responde duplicate_name y no cambia nada", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    await ents.createProjectGroup(alice, book.id, "Objetos");

    let joining!: Promise<unknown>;
    // Un grupo que la entrada todavía no ve: el repetido solo lo detecta el índice único.
    await owner.begin(async (tx) => {
      await tx`
        INSERT INTO sunwriter.entity_groups (owner_id, series_id, name, position)
        VALUES (${alice}, ${series.id}, 'objetos', 'z5')`;
      joining = svc.addProject(alice, series.id, book.id);
      joining.catch(() => {});
      await waitForBlocked(1);
    });
    await expect(joining).rejects.toMatchObject({ code: "duplicate_name" });
    expect((await row(book.id)).series_id).toBeNull();
  });

  it("al entrar, si se pasa un límite se conserva todo", async () => {
    const series = await svc.createSeries(alice, "Llena");
    const book = await newBook("Libro");
    for (let i = 0; i < 19; i++) await ents.createSeriesGroup(alice, series.id, `saga ${i}`);
    await ents.createProjectGroup(alice, book.id, "del libro");
    const [sagaPeople] = await ents.listSeriesGroups(alice, series.id);
    await addFields(sagaPeople, Array.from({ length: 46 }, (_, i) => `s${i}`), "Group");
    const [people] = await ents.listProjectGroups(alice, book.id);
    await addFields(people, ["uno más"], "Group");

    await svc.addProject(alice, series.id, book.id);
    const groups = await ents.listSeriesGroups(alice, series.id);
    expect(groups).toHaveLength(21);
    expect(groups[0].fields).toHaveLength(51);
  });

  it("al salir, el libro se lleva una copia de los grupos con keys nuevas; las fichas se quedan", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    await svc.addProject(alice, series.id, book.id);
    const [people] = await ents.listSeriesGroups(alice, series.id);
    const hero = await ents.createType(alice, people.id, "Héroe");
    await addFields(hero, ["Arco"], "Type");
    await ents.createSeriesGroup(alice, series.id, "Objetos");
    await addSeriesEntity(ents, alice, series.id, "Eva");

    await svc.removeProject(alice, series.id, book.id);

    const groups = await ents.listProjectGroups(alice, book.id);
    expect(groups.map((g) => [g.name ?? g.builtin, g.project_id])).toEqual([["characters", book.id], ["Objetos", book.id]]);
    expect(groups[0].types).toMatchObject([{ name: "Héroe", fields: [{ label: "Arco" }] }]);
    expect(groups[0].fields.map((f) => f.builtin)).toEqual(["age", "appearance", "personality", "origin"]);
    expect(groups[0].fields[0].key).not.toBe(people.fields[0].key);
    expect(await ents.listProjectEntities(alice, book.id)).toEqual([]);
    expect(await ents.listSeriesEntities(alice, series.id)).toHaveLength(1);
  });

  it("una saga con fichas no se borra; sin ellas, sus libros se quedan con los grupos", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    await svc.addProject(alice, series.id, book.id);
    await ents.createSeriesGroup(alice, series.id, "Objetos");
    const eva = await addSeriesEntity(ents, alice, series.id, "Eva");

    await expectError(svc.deleteSeries(alice, series.id), "series_not_empty");
    expect((await svc.getSeries(alice, series.id)).projects).toHaveLength(1);

    await ents.deleteEntity(alice, eva.id);
    await svc.deleteSeries(alice, series.id);
    expect((await ents.listProjectGroups(alice, book.id)).map((g) => g.name ?? g.builtin))
      .toEqual(["characters", "Objetos"]);
  });

  it("borrar un libro de la saga no toca las fichas; no se puede crear con un grupo que ya se unió", async () => {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    const [own] = await ents.listProjectGroups(alice, book.id);
    await svc.addProject(alice, series.id, book.id);
    await expect(add(book.id, "x", own.id)).rejects.toSatisfy((e) => e instanceof EntityError && e.code === "not_found");
    await addProjectEntity(ents, alice, book.id, "Eva");
    await books.deleteProject(alice, book.id);
    expect(await ents.listSeriesEntities(alice, series.id)).toHaveLength(1);
  });
});

describe("aislamiento entre escritores", () => {
  it("lo de Alice no existe para Bob, y no se pueden mezclar sagas y libros", async () => {
    const { series, a, b } = await seedSaga(alice);
    const mine = await seedSaga(bob);
    const loose = await newBook("suelto de Alice");
    const bobBook = await newBook("suelto de Bob", bob);
    const snapshot = await svc.getSeries(alice, series.id);
    const target = { afterId: null, beforeId: b.id };

    expect((await svc.listSeries(bob)).map((s) => s.id)).toEqual([mine.series.id]);
    await expectError(svc.getSeries(bob, series.id), "not_found");
    await expectError(svc.renameSeries(bob, series.id, "robada"), "not_found");
    await expectError(svc.deleteSeries(bob, series.id), "not_found");
    await expectError(svc.addProject(bob, series.id, bobBook.id), "not_found"); // libro propio, saga ajena
    await expectError(svc.addProject(bob, mine.series.id, loose.id), "not_found"); // libro ajeno, saga propia
    await expectError(svc.addProject(bob, mine.series.id, a.id), "not_found"); // ajeno y ya en otra: no 409
    await expectError(svc.removeProject(bob, series.id, a.id), "not_found");
    await expectError(svc.removeProject(bob, mine.series.id, a.id), "not_found");
    await expectError(svc.moveProject(bob, series.id, a.id, target), "not_found");
    await expectError(svc.moveProject(bob, mine.series.id, a.id, target), "not_found");
    await expectError(svc.moveProject(bob, mine.series.id, mine.a.id, target), "invalid_move");

    expect(await svc.getSeries(alice, series.id)).toEqual(snapshot);
    expect(await row(loose.id)).toMatchObject({ series_id: null });
    expect(await row(bobBook.id, bob)).toMatchObject({ series_id: null });
    expect((await svc.getSeries(bob, mine.series.id)).series.project_count).toBe(3);
  });
});
