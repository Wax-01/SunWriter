import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createManuscriptService } from "../manuscript/service";
import { createEntitySchema, saveTemplateSchema, updateEntitySchema, type EntityKind } from "./schemas";
import { createEntityService, EntityError } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const svc = createEntityService({ sql });
const books = createManuscriptService({ sql });

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`fichas${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

// La API de sagas es de otro ticket: se crean con SQL.
async function createSeries(userId: string): Promise<string> {
  const [s] = await withUser(sql, userId, (tx) =>
    tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga') RETURNING id`);
  return s.id;
}
const joinSeries = (userId: string, projectId: string, seriesId: string) =>
  withUser(sql, userId, (tx) =>
    tx`UPDATE sunwriter.projects SET series_id = ${seriesId}, series_position = 'a0' WHERE id = ${projectId}`);

const newBook = async (userId: string) => (await books.createProject(userId, "Novela")).id;

// Las entradas pasan por los mismos esquemas que usa la API.
const create = (body: unknown) => createEntitySchema.parse(body);
const patch = (body: unknown) => updateEntitySchema.parse(body);
const tpl = (baseVersion: number, fields: unknown[]) => saveTemplateSchema.parse({ baseVersion, fields });

const character = (name: string, more: object = {}) => create({ kind: "character", name, ...more });
const place = (name: string, more: object = {}) => create({ kind: "place", name, ...more });

async function expectError(p: Promise<unknown>, code: EntityError["code"], details?: object) {
  await expect(p).rejects.toSatisfy((e) => e instanceof EntityError && e.code === code);
  if (details) await expect(p).rejects.toMatchObject({ details });
}

let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

describe("plantilla", () => {
  it("sin guardar: vacía con versión 0; se crea, y crearla otra vez es un conflicto", async () => {
    const user = await createUser();
    expect(await svc.getTemplate(user, "character")).toEqual({ kind: "character", fields: [], version: 0 });
    const saved = await svc.saveTemplate(user, "character", tpl(0, [{ label: "Miedos", type: "long_text" }]));
    expect(saved).toMatchObject({ version: 1, fields: [{ label: "Miedos", type: "long_text" }] });
    expect(await svc.getTemplate(user, "character")).toEqual(saved);
    await expectError(svc.saveTemplate(user, "character", tpl(0, [])), "version_conflict", { currentVersion: 1 });
    await expectError(svc.saveTemplate(user, "place", tpl(3, [])), "version_conflict", { currentVersion: 0 });
    // Los dos tipos son independientes.
    expect((await svc.getTemplate(user, "place")).fields).toEqual([]);
  });

  it("dos creaciones simultáneas: una gana y la otra recibe conflicto", async () => {
    const user = await createUser();
    const results = await Promise.allSettled([
      svc.saveTemplate(user, "character", tpl(0, [{ label: "A", type: "text" }])),
      svc.saveTemplate(user, "character", tpl(0, [{ label: "B", type: "text" }])),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(failed.reason).toMatchObject({ code: "version_conflict", details: { currentVersion: 1 } });
  });

  it("renombrar conserva key y valores; quitar un campo no borra el valor y luego solo se puede borrar", async () => {
    const user = await createUser();
    const book = await newBook(user);
    const t1 = await svc.saveTemplate(user, "character", tpl(0, [{ label: "Miedos", type: "text" }]));
    const key = t1.fields[0].key;
    const ana = await svc.createProjectEntity(user, book, character("Ana", { extra: { [key]: "el mar" } }));

    const t2 = await svc.saveTemplate(user, "character", tpl(1, [{ key, label: "Temores", type: "long_text" }]));
    expect(t2).toMatchObject({ version: 2, fields: [{ key, label: "Temores", type: "long_text" }] });
    expect((await svc.getEntity(user, ana.id)).extra).toEqual({ [key]: "el mar" });

    await svc.saveTemplate(user, "character", tpl(2, []));
    expect((await svc.getEntity(user, ana.id)).extra).toEqual({ [key]: "el mar" });
    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 1, extra: { [key]: "otro" } })), "invalid_extra");
    // Una key borrada no se puede "revivir" desde el cliente.
    await expectError(svc.saveTemplate(user, "character", tpl(3, [{ key, label: "x", type: "text" }])), "invalid_template");
    const cleared = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, extra: { [key]: null } }));
    expect(cleared.extra).toEqual({});
  });

  it("jsonb guarda un arreglo y un objeto, no texto", async () => {
    const user = await createUser();
    const book = await newBook(user);
    const t = await svc.saveTemplate(user, "place", tpl(0, [{ label: "Clima", type: "text" }]));
    await svc.createProjectEntity(user, book, place("Puerto", { extra: { [t.fields[0].key]: "frío" } }));
    const [row] = await withUser(sql, user, (tx) => tx<{ f: string; e: string }[]>`
      SELECT (SELECT jsonb_typeof(fields) FROM sunwriter.entity_templates) AS f,
             (SELECT jsonb_typeof(extra) FROM sunwriter.entities) AS e`);
    expect(row).toEqual({ f: "array", e: "object" });
  });
});

describe("fichas", () => {
  it.each(["project", "series"] as const)("CRUD de personaje y de lugar (%s)", async (owner) => {
    const user = await createUser();
    const ownerId = owner === "project" ? await newBook(user) : await createSeries(user);
    const add = owner === "project" ? svc.createProjectEntity : svc.createSeriesEntity;
    const list = owner === "project" ? svc.listProjectEntities : svc.listSeriesEntities;

    const ana = await add(user, ownerId, character("Ana", { age: "unos 300 años", origin: "Norte" }));
    expect(ana).toMatchObject({
      kind: "character", name: "Ana", age: "unos 300 años", origin: "Norte", appearance: null, personality: null,
      extra: {}, version: 1,
      project_id: owner === "project" ? ownerId : null, series_id: owner === "series" ? ownerId : null,
    });
    expect(ana).not.toHaveProperty("description");

    const port = await add(user, ownerId, place("Puerto", { description: "Con niebla" }));
    expect(port).toMatchObject({ kind: "place", description: "Con niebla" });
    for (const f of ["age", "appearance", "personality", "origin"]) expect(port).not.toHaveProperty(f);

    const v2 = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, personality: "Terca", origin: null }));
    expect(v2).toMatchObject({ version: 2, name: "Ana", age: "unos 300 años", personality: "Terca", origin: null });
    const p2 = await svc.updateEntity(user, port.id, patch({ baseVersion: 1, name: "Puerto Viejo" }));
    expect(p2).toMatchObject({ version: 2, name: "Puerto Viejo", description: "Con niebla" });
    expect(await svc.getEntity(user, ana.id)).toEqual(v2);

    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 1, name: "Pisada" })),
      "version_conflict", { currentVersion: 2 });
    expect((await svc.getEntity(user, ana.id)).name).toBe("Ana");

    await svc.deleteEntity(user, ana.id); // sin versión
    await svc.deleteEntity(user, port.id);
    expect(await list(user, ownerId)).toEqual([]);
    await expectError(svc.getEntity(user, ana.id), "not_found");
    await expectError(svc.deleteEntity(user, ana.id), "not_found");
  });

  it("el PATCH rechaza campos de otro tipo", async () => {
    const book = await newBook(alice);
    const ana = await svc.createProjectEntity(alice, book, character("Ana"));
    const port = await svc.createProjectEntity(alice, book, place("Puerto"));
    await expectError(svc.updateEntity(alice, ana.id, patch({ baseVersion: 1, description: "x" })), "invalid_input");
    await expectError(svc.updateEntity(alice, port.id, patch({ baseVersion: 1, age: null })), "invalid_input");
    expect((await svc.getEntity(alice, port.id)).version).toBe(1);
  });

  it("extra: se valida contra la plantilla de su tipo y se fusiona por key", async () => {
    const user = await createUser();
    const book = await newBook(user);
    const t = await svc.saveTemplate(user, "character", tpl(0, [
      { label: "Arma", type: "text" }, { label: "Miedos", type: "long_text" },
    ]));
    const [weapon, fears] = t.fields.map((f) => f.key);

    await expectError(svc.createProjectEntity(user, book, character("x", { extra: { f_noexiste00: "1" } })), "invalid_extra");
    // Las keys de personaje no valen en un lugar.
    await expectError(svc.createProjectEntity(user, book, place("x", { extra: { [weapon]: "1" } })), "invalid_extra");
    expect(await svc.listProjectEntities(user, book)).toEqual([]);

    const ana = await svc.createProjectEntity(user, book, character("Ana", { extra: { [weapon]: "Arco", [fears]: "  " } }));
    expect(ana.extra).toEqual({ [weapon]: "Arco" });
    const v2 = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, extra: { [fears]: "Alturas" } }));
    expect(v2.extra).toEqual({ [weapon]: "Arco", [fears]: "Alturas" });
    const v3 = await svc.updateEntity(user, ana.id, patch({ baseVersion: 2, extra: { [weapon]: null } }));
    expect(v3).toMatchObject({ version: 3, extra: { [fears]: "Alturas" } });
  });

  it("crear, editar y borrar una ficha no cambia updated_at del libro", async () => {
    const book = await newBook(alice);
    const stamp = async () =>
      (await books.listProjects(alice)).find((p) => p.id === book)!.updated_at.toISOString();
    const before = await stamp();
    const ana = await svc.createProjectEntity(alice, book, character("Ana"));
    await svc.updateEntity(alice, ana.id, patch({ baseVersion: 1, age: "20" }));
    await svc.deleteEntity(alice, ana.id);
    expect(await stamp()).toBe(before);
  });
});

describe("listados", () => {
  const names = (list: { name: string }[]) => list.map((e) => e.name);

  it("por libro y saga, con filtro por tipo, orden por nombre y disponibles con su origen", async () => {
    const user = await createUser();
    const [series, otherSeries] = [await createSeries(user), await createSeries(user)];
    const [book, otherBook] = [await newBook(user), await newBook(user)];
    await joinSeries(user, book, series);

    for (const [n, kind] of [["carla", "character"], ["Beto", "character"], ["aldea", "place"]] as const) {
      await svc.createProjectEntity(user, book, create({ kind, name: n }));
    }
    for (const [n, kind] of [["Zoe", "character"], ["abadía", "place"]] as const) {
      await svc.createSeriesEntity(user, series, create({ kind, name: n }));
    }
    await svc.createSeriesEntity(user, otherSeries, character("De otra saga"));
    await svc.createProjectEntity(user, otherBook, character("De otro libro"));

    expect(names(await svc.listProjectEntities(user, book))).toEqual(["aldea", "Beto", "carla"]);
    expect(names(await svc.listProjectEntities(user, book, "character"))).toEqual(["Beto", "carla"]);
    expect(names(await svc.listSeriesEntities(user, series))).toEqual(["abadía", "Zoe"]);
    expect(names(await svc.listSeriesEntities(user, series, "place"))).toEqual(["abadía"]);

    const available = await svc.listAvailableEntities(user, book);
    expect(available.map((e) => [e.name, e.source])).toEqual([
      ["aldea", "project"], ["Beto", "project"], ["carla", "project"], ["abadía", "series"], ["Zoe", "series"],
    ]);
    const kind: EntityKind = "place";
    expect(names(await svc.listAvailableEntities(user, book, kind))).toEqual(["aldea", "abadía"]);
    // Un libro sin saga: solo las suyas.
    expect(names(await svc.listAvailableEntities(user, otherBook))).toEqual(["De otro libro"]);
  });
});

describe("aislamiento entre autores", () => {
  it("lo ajeno responde not_found y queda intacto", async () => {
    const book = await newBook(alice);
    const series = await createSeries(alice);
    const inBook = await svc.createProjectEntity(alice, book, character("Ana"));
    const inSeries = await svc.createSeriesEntity(alice, series, character("Eva"));

    for (const { id } of [inBook, inSeries]) {
      await expectError(svc.getEntity(bob, id), "not_found");
      await expectError(svc.updateEntity(bob, id, patch({ baseVersion: 1, name: "Robada" })), "not_found");
      // Ni siquiera una versión equivocada revela que la ficha existe.
      await expectError(svc.updateEntity(bob, id, patch({ baseVersion: 9, name: "Robada" })), "not_found");
      await expectError(svc.deleteEntity(bob, id), "not_found");
    }
    await expectError(svc.listProjectEntities(bob, book), "not_found");
    await expectError(svc.listAvailableEntities(bob, book), "not_found");
    await expectError(svc.listSeriesEntities(bob, series), "not_found");
    await expectError(svc.createProjectEntity(bob, book, character("x")), "not_found");
    await expectError(svc.createSeriesEntity(bob, series, character("x")), "not_found");

    expect(await svc.getEntity(alice, inBook.id)).toEqual(inBook);
    expect(await svc.getEntity(alice, inSeries.id)).toEqual(inSeries);
    expect(await svc.listProjectEntities(alice, book)).toHaveLength(1);
    expect(await svc.listSeriesEntities(alice, series)).toHaveLength(1);
  });

  describe("¿en qué escenas aparece la ficha?", () => {
    const mdoc = (...ids: string[]) => ({
      type: "doc",
      content: [{ type: "paragraph", content: ids.map((id) => ({ type: "mention", attrs: { id, label: "X" } })) }],
    });
    const put = (userId: string, projectId: string, position: string, seriesId: string) =>
      withUser(sql, userId, (tx) =>
        tx`UPDATE sunwriter.projects SET series_id = ${seriesId}, series_position = ${position} WHERE id = ${projectId}`);
    /** Escena nueva en un capítulo nuevo del libro que menciona las fichas dadas. */
    async function sceneMentioning(userId: string, bookId: string, chapterTitle: string, title: string, ...ids: string[]) {
      const chapter = await books.createChapter(userId, bookId, chapterTitle);
      const scene = await books.createScene(userId, chapter.id, title);
      await books.saveContent(userId, scene.id, { content: mdoc(...ids) as never, baseVersion: 1 });
      return { chapter, scene };
    }

    it("ficha de libro: un grupo, escenas en orden de lectura aunque se crearan o movieran en otro orden", async () => {
      const book = await newBook(alice);
      const ana = await svc.createProjectEntity(alice, book, character("Ana"));
      // Se crean el capítulo II y el I; luego se mueve el II al principio.
      const one = await sceneMentioning(alice, book, "Uno", "s-uno", ana.id);
      const two = await sceneMentioning(alice, book, "Dos", "s-dos", ana.id);
      const extra = await books.createScene(alice, two.chapter.id, "s-dos-b");
      await books.saveContent(alice, extra.id, { content: mdoc(ana.id) as never, baseVersion: 1 });
      await books.moveChapter(alice, two.chapter.id, { afterId: null, beforeId: one.chapter.id });
      await books.moveScene(alice, extra.id, { afterId: null, beforeId: two.scene.id });

      const res = await svc.listEntityScenes(alice, ana.id);
      expect(res.entity).toEqual({ id: ana.id, kind: "character", name: "Ana", project_id: book, series_id: null });
      expect(res.books).toHaveLength(1);
      expect(res.books[0]).toMatchObject({ id: book, title: "Novela" });
      expect(res.books[0].scenes).toEqual([
        { id: extra.id, title: "s-dos-b", synopsis: "", chapter: { id: two.chapter.id, title: "Dos" }, foundBy: ["mention"] },
        { id: two.scene.id, title: "s-dos", synopsis: "", chapter: { id: two.chapter.id, title: "Dos" }, foundBy: ["mention"] },
        { id: one.scene.id, title: "s-uno", synopsis: "", chapter: { id: one.chapter.id, title: "Uno" }, foundBy: ["mention"] },
      ]);
    });

    it("ficha de saga: un grupo por libro en el orden de la saga; los libros sin apariciones se omiten", async () => {
      const series = await createSeries(alice);
      const [b1, b2, b3] = [await newBook(alice), await newBook(alice), await newBook(alice)];
      // Orden de la saga distinto del de creación: b3, b1, b2.
      await put(alice, b3, "a0", series);
      await put(alice, b1, "a1", series);
      await put(alice, b2, "a2", series);
      const eva = await svc.createSeriesEntity(alice, series, character("Eva"));
      const s1 = await sceneMentioning(alice, b1, "I", "en b1", eva.id);
      await sceneMentioning(alice, b2, "I", "sin Eva");
      const s3 = await sceneMentioning(alice, b3, "I", "en b3", eva.id);

      const res = await svc.listEntityScenes(alice, eva.id);
      expect(res.entity).toMatchObject({ id: eva.id, project_id: null, series_id: series });
      expect(res.books.map((b) => [b.id, b.scenes.map((s) => s.id)])).toEqual([[b3, [s3.scene.id]], [b1, [s1.scene.id]]]);
    });

    it("ficha de libro cuyo libro está en una saga con otros libros con escenas: un solo grupo (Q6)", async () => {
      const series = await createSeries(alice);
      const [b1, b2, b3] = [await newBook(alice), await newBook(alice), await newBook(alice)];
      await put(alice, b1, "a0", series);
      await put(alice, b2, "a1", series);
      await put(alice, b3, "a2", series);
      const ana = await svc.createProjectEntity(alice, b2, character("Ana"));
      const eva = await svc.createSeriesEntity(alice, series, character("Eva"));
      await sceneMentioning(alice, b1, "I", "otra en b1", eva.id);
      await sceneMentioning(alice, b3, "I", "otra en b3", eva.id);
      const mine = await sceneMentioning(alice, b2, "I", "en b2", ana.id);

      const res = await svc.listEntityScenes(alice, ana.id);
      expect(res.books.map((b) => [b.id, b.scenes.map((s) => s.id)])).toEqual([[b2, [mine.scene.id]]]);
    });

    it("sin apariciones: books vacío; una ficha de libro no mezcla otros libros", async () => {
      const book = await newBook(alice);
      const ana = await svc.createProjectEntity(alice, book, character("Ana"));
      expect((await svc.listEntityScenes(alice, ana.id)).books).toEqual([]);
    });

    it("404 si no existe o es de otro usuario; nunca devuelve escenas de otro usuario", async () => {
      const [aliceBook, bobBook] = [await newBook(alice), await newBook(bob)];
      const ana = await svc.createProjectEntity(alice, aliceBook, character("Ana"));
      const bea = await svc.createProjectEntity(bob, bobBook, character("Bea"));
      const mine = await sceneMentioning(alice, aliceBook, "I", "de Alice", ana.id);
      await sceneMentioning(bob, bobBook, "I", "de Bob", bea.id);

      await expectError(svc.listEntityScenes(bob, ana.id), "not_found");
      await expectError(svc.listEntityScenes(alice, "00000000-0000-4000-8000-000000000000"), "not_found");
      const res = await svc.listEntityScenes(alice, ana.id);
      expect(res.books.flatMap((b) => b.scenes.map((s) => s.id))).toEqual([mine.scene.id]);
      expect(JSON.stringify(await svc.listEntityScenes(bob, bea.id))).not.toContain(mine.scene.id);
    });
  });

  it("cada autor tiene su plantilla y no puede usar las keys de otro", async () => {
    const [ana, eva] = [await createUser(), await createUser()];
    const t = await svc.saveTemplate(ana, "character", tpl(0, [{ label: "Secreto", type: "text" }]));
    expect(await svc.getTemplate(eva, "character")).toEqual({ kind: "character", fields: [], version: 0 });
    const book = await newBook(eva);
    await expectError(
      svc.createProjectEntity(eva, book, character("x", { extra: { [t.fields[0].key]: "1" } })), "invalid_extra");
    await svc.saveTemplate(eva, "character", tpl(0, [{ label: "Otro", type: "text" }]));
    expect(await svc.getTemplate(ana, "character")).toEqual(t);
  });
});
