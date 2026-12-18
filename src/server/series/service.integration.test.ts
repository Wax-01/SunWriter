import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createEntitySchema } from "../entities/schemas";
import { createEntityService } from "../entities/service";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesService, SeriesError, type SeriesService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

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

  it("un libro que está en otra saga: already_in_series", async () => {
    const { a } = await seedSaga();
    const other = await svc.createSeries(alice, "Otra");
    await expectError(svc.addProject(alice, other.id, a.id), "already_in_series");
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
  const character = (name: string) => createEntitySchema.parse({ kind: "character", name });
  const mdoc = (...ids: string[]) => ({
    type: "doc",
    content: [{ type: "paragraph", content: ids.map((id) => ({ type: "mention", attrs: { id, label: "X" } })) }],
  });
  const rows = (sceneId: string) =>
    withUser(sql, alice, async (tx) =>
      (await tx<{ entity_id: string }[]>`SELECT entity_id FROM sunwriter.scene_entities WHERE scene_id = ${sceneId}`)
        .map((r) => r.entity_id).sort());
  const sorted = (...ids: string[]) => [...ids].sort();

  /** Libro en una saga, con una escena que menciona una ficha de la saga y una del libro. */
  async function seed() {
    const series = await svc.createSeries(alice, "Saga");
    const book = await newBook("Libro");
    await svc.addProject(alice, series.id, book.id);
    const chapter = await books.createChapter(alice, book.id, "I");
    const scene = await books.createScene(alice, chapter.id, "escena");
    const sagaEnt = await ents.createSeriesEntity(alice, series.id, character("De la saga"));
    const bookEnt = await ents.createProjectEntity(alice, book.id, character("Del libro"));
    const content = mdoc(sagaEnt.id, bookEnt.id);
    await books.saveContent(alice, scene.id, { content, baseVersion: 1 });
    return { series, book, scene, sagaEnt, bookEnt, content };
  }

  it("sacar el libro quita solo las filas de la saga y no toca el contenido; volver las restaura", async () => {
    const { series, book, scene, sagaEnt, bookEnt, content } = await seed();
    expect(await rows(scene.id)).toEqual(sorted(sagaEnt.id, bookEnt.id));

    await svc.removeProject(alice, series.id, book.id);
    expect(await rows(scene.id)).toEqual([bookEnt.id]);
    expect((await books.getScene(alice, scene.id)).content).toEqual(content);

    await svc.addProject(alice, series.id, book.id);
    expect(await rows(scene.id)).toEqual(sorted(sagaEnt.id, bookEnt.id)); // sin volver a guardar la escena
  });

  it("meterlo en otra saga no recupera las menciones a la saga anterior", async () => {
    const { series, book, scene, bookEnt } = await seed();
    await svc.removeProject(alice, series.id, book.id);
    const other = await svc.createSeries(alice, "Otra");
    await svc.addProject(alice, other.id, book.id);
    expect(await rows(scene.id)).toEqual([bookEnt.id]);
  });

  it("agregar un libro que ya está en la saga (idempotente) no cambia nada", async () => {
    const { series, book, scene, sagaEnt, bookEnt } = await seed();
    // Se quita a mano una fila: si el caso idempotente re-sincronizara, volvería.
    await withUser(sql, alice, (tx) => tx`DELETE FROM sunwriter.scene_entities WHERE scene_id = ${scene.id} AND entity_id = ${sagaEnt.id}`);
    expect(await svc.addProject(alice, series.id, book.id)).toMatchObject({ created: false });
    expect(await rows(scene.id)).toEqual([bookEnt.id]);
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
