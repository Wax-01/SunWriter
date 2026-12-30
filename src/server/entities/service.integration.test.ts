import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "../db/with-user";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesService } from "../series/service";
import { lockStructure } from "./repository";
import { createEntitySchema, updateEntitySchema, updateTemplateSchema } from "./schemas";
import { createEntityService, EntityError } from "./service";
import { addProjectEntity, addSeriesEntity } from "./test-fixtures";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const svc = createEntityService({ sql });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => owner.end());
const books = createManuscriptService({ sql });
const sagas = createSeriesService({ sql });

let seq = 0;
async function createUser(): Promise<string> {
  const [u] = await sql<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`fichas${++seq}-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
  return u.id;
}

const createSeries = async (userId: string) => (await sagas.createSeries(userId, "Saga")).id;
const newBook = async (userId: string) => (await books.createProject(userId, "Novela")).id;

// Las entradas pasan por los mismos esquemas que usa la API.
const create = (body: unknown) => createEntitySchema.parse(body);
const patch = (body: unknown) => updateEntitySchema.parse(body);
const tpl = (body: unknown) => updateTemplateSchema.parse(body);
type Field = { key: string; label: string | null; type: "text" | "long_text" };
/** La plantilla tal como la manda el cliente. */
const sent = (fields: Field[]) => fields.map(({ key, label, type }) => ({ key, label, type }));

const groupsOf = (userId: string, projectId: string) => svc.listProjectGroups(userId, projectId);

/** Libro con el grupo "Personajes" y sus cuatro campos (keys en orden: edad, apariencia, personalidad, origen). */
async function setup() {
  const user = await createUser();
  const book = await newBook(user);
  const [characters] = await groupsOf(user, book);
  const [age, appearance, personality, origin] = characters.fields.map((f) => f.key);
  return { user, book, characters, age, appearance, personality, origin };
}

/** Añade campos al final de la plantilla de un grupo o tipo y devuelve sus keys. */
async function addFields(
  userId: string, target: { id: string; version: number; fields: Field[] }, labels: string[], kind: "Group" | "Type",
) {
  const update = kind === "Group" ? svc.updateGroup : svc.updateType;
  const saved = await update(userId, target.id, tpl({
    baseVersion: target.version, fields: [...sent(target.fields), ...labels.map((label) => ({ label, type: "text" }))],
  }));
  return { saved, keys: saved.fields.slice(target.fields.length).map((f) => f.key) };
}

async function expectError(p: Promise<unknown>, code: EntityError["code"], details?: object) {
  await expect(p).rejects.toSatisfy((e) => e instanceof EntityError && e.code === code);
  if (details) await expect(p).rejects.toMatchObject({ details });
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

let alice: string;
let bob: string;
beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
});

describe("grupos", () => {
  it("un libro y una saga nacen con Personajes y sus cuatro campos, sin nombre guardado", async () => {
    const user = await createUser();
    const book = await newBook(user);
    const series = await createSeries(user);
    for (const groups of [await groupsOf(user, book), await svc.listSeriesGroups(user, series)]) {
      expect(groups).toMatchObject([{ name: null, builtin: "characters", version: 1, types: [] }]);
      expect(groups[0].fields.map((f) => [f.builtin, f.label, f.type])).toEqual([
        ["age", null, "text"], ["appearance", null, "long_text"], ["personality", null, "long_text"],
        ["origin", null, "long_text"],
      ]);
    }
  });

  it("crear, renombrar, ordenar y borrar; sin nombres repetidos y siempre queda uno", async () => {
    const { user, book, characters } = await setup();
    const things = await svc.createProjectGroup(user, book, "Objetos");
    const boats = await svc.createProjectGroup(user, book, "Naves");
    expect(things).toMatchObject({ name: "Objetos", builtin: null, fields: [], project_id: book });
    for (const name of ["objetos", "Personajes", "CHARACTERS"]) {
      await expectError(svc.createProjectGroup(user, book, name), "duplicate_name");
    }
    await expectError(svc.updateGroup(user, boats.id, tpl({ baseVersion: 1, name: "Objetos" })), "duplicate_name");

    const renamed = await svc.updateGroup(user, characters.id, tpl({ baseVersion: 1, name: "Gente" }));
    expect(renamed).toMatchObject({ name: "Gente", builtin: null, version: 2, fields: characters.fields });
    await expectError(svc.updateGroup(user, characters.id, tpl({ baseVersion: 1, name: "X" })), "version_conflict",
      { currentVersion: 2 });

    const names = async () => (await groupsOf(user, book)).map((g) => g.name);
    await svc.moveGroup(user, boats.id, { afterId: null, beforeId: characters.id });
    expect(await names()).toEqual(["Naves", "Gente", "Objetos"]);
    await svc.moveGroup(user, boats.id, { afterId: things.id, beforeId: null });
    expect(await names()).toEqual(["Gente", "Objetos", "Naves"]);
    await expectError(svc.moveGroup(user, boats.id, { afterId: characters.id, beforeId: null }), "stale_move");
    await expectError(svc.moveGroup(user, boats.id, { afterId: boats.id, beforeId: null }), "invalid_move");
    await expectError(svc.moveGroup(user, boats.id, { afterId: null, beforeId: null }), "invalid_move");

    await svc.deleteGroup(user, things.id);
    await svc.deleteGroup(user, boats.id);
    await expectError(svc.deleteGroup(user, characters.id), "last_group");
  });

  it("borrar un grupo con fichas pide a cuál moverlas: el valor pasa al campo de igual nombre", async () => {
    const { user, book, characters, age } = await setup();
    const things = await svc.createProjectGroup(user, book, "Objetos");
    const { keys: [thingAge, owner] } = await addFields(user, things, ["Age", "Dueño"], "Group");
    const ring = await svc.createProjectEntity(user, book, create({
      name: "Anillo", groupId: things.id, extra: { [thingAge]: "300", [owner]: "Ana" },
    }));

    await expectError(svc.deleteGroup(user, things.id), "group_not_empty", { entityCount: 1 });
    await expectError(svc.deleteGroup(user, things.id, things.id), "invalid_input");
    await svc.deleteGroup(user, things.id, characters.id);

    const moved = await svc.getEntity(user, ring.id);
    expect(moved).toMatchObject({ group_id: characters.id, type_id: null, version: 2 });
    expect(moved.extra).toEqual({ [age]: "300", [owner]: "Ana" });
    expect(moved.surplus).toEqual([{ key: owner, label: "Dueño", builtin: null, type: "text" }]);
  });

  it("límite de 20 grupos y 20 tipos, con el límite en los detalles; dos altas a la vez no lo saltan", async () => {
    const { user, book, characters } = await setup();
    for (let i = 0; i < 18; i++) await svc.createProjectGroup(user, book, `g${i}`);
    const results = await Promise.allSettled([
      svc.createProjectGroup(user, book, "a"), svc.createProjectGroup(user, book, "b"),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    await expectError(svc.createProjectGroup(user, book, "c"), "limit_reached", { limit: "groups", max: 20 });

    for (let i = 0; i < 20; i++) await svc.createType(user, characters.id, `t${i}`);
    await expectError(svc.createType(user, characters.id, "uno más"), "limit_reached", { limit: "types", max: 20 });
  });

  it("la plantilla admite 50 campos contando los que venían por defecto", async () => {
    const { user, characters } = await setup();
    const labels = Array.from({ length: 46 }, (_, i) => `c${i}`);
    const { saved } = await addFields(user, characters, labels, "Group");
    expect(saved.fields).toHaveLength(50);
    await expectError(addFields(user, saved, ["de más"], "Group"), "invalid_template");
  });
});

describe("cerrojos", () => {
  it.each(["grupo", "tipo"])("borrar un %s no se interbloquea con un guardado que bloquea sus fichas por id", async (what) => {
    const { user, book, characters } = await setup();
    const things = await svc.createProjectGroup(user, book, "Objetos");
    const type = await svc.createType(user, things.id, "Tipo");
    const make = () => svc.createProjectEntity(user, book, create({ name: "-", groupId: things.id, typeId: type.id }));
    const [low, high] = [await make(), await make()].map((e) => e.id).sort();
    // Por nombre van en el orden contrario al de sus ids.
    await owner`UPDATE sunwriter.entities SET name = 'b' WHERE id = ${low}`;
    await owner`UPDATE sunwriter.entities SET name = 'a' WHERE id = ${high}`;

    let deletion!: Promise<unknown>;
    // Como el autoguardado: bloquea las fichas que menciona, de una en una por id.
    await owner.begin(async (tx) => {
      await tx`SELECT id FROM sunwriter.entities WHERE id = ${low} FOR SHARE`;
      deletion = what === "grupo" ? svc.deleteGroup(user, things.id, characters.id) : svc.deleteType(user, type.id);
      deletion.catch(() => {});
      await waitForBlocked(1);
      await tx`SELECT id FROM sunwriter.entities WHERE id = ${high} FOR SHARE`;
    });
    await deletion;
    expect((await svc.getEntity(user, low)).type_id).toBeNull();
  });

  it("leer fichas y grupos espera a que termine un cambio de estructura", async () => {
    const { user, book, characters } = await setup();
    const ana = await addProjectEntity(svc, user, book, "Ana");
    const series = await createSeries(user);
    let reads: Promise<unknown>[] = [];
    await withUser(sql, user, async (tx) => {
      await lockStructure(tx, "exclusive");
      reads = [
        svc.getEntity(user, ana.id), svc.listProjectEntities(user, book), svc.listSeriesEntities(user, series),
        svc.listProjectGroups(user, book), svc.listSeriesGroups(user, series), svc.getGroup(user, characters.id),
        svc.getGroupUsage(user, characters.id),
      ];
      await waitForBlocked(reads.length);
    });
    await Promise.all(reads);
  });

  it("un nombre que solo la BD considera repetido responde duplicate_name", async () => {
    const { user, book, characters } = await setup();
    await svc.createProjectGroup(user, book, "ΑΣ");
    await expectError(svc.createProjectGroup(user, book, "ασ"), "duplicate_name");
    await svc.createProjectGroup(user, book, "İ");
    await expectError(svc.createProjectGroup(user, book, "i"), "duplicate_name");
    await svc.createType(user, characters.id, "İ");
    await expectError(svc.createType(user, characters.id, "i"), "duplicate_name");

    // Uno que la comprobación previa no ve (todavía sin confirmar): lo detecta el índice único.
    let creating!: Promise<unknown>;
    await owner.begin(async (tx) => {
      await tx`
        INSERT INTO sunwriter.entity_groups (owner_id, project_id, name, position)
        VALUES (${user}, ${book}, 'objetos', 'z5')`;
      creating = svc.createProjectGroup(user, book, "Objetos");
      creating.catch(() => {});
      await waitForBlocked(1);
    });
    await expectError(creating, "duplicate_name");
  });
});

describe("tipos y campos", () => {
  it("la ficha suma los campos del grupo y los del tipo; el nombre del tipo no se repite en su grupo", async () => {
    const { user, book, characters, age } = await setup();
    const hero = await svc.createType(user, characters.id, "Protagonista");
    await expectError(svc.createType(user, characters.id, "protagonista"), "duplicate_name");
    const { keys: [arc] } = await addFields(user, hero, ["Arco"], "Type");
    const ana = await svc.createProjectEntity(user, book, create({
      name: "Ana", groupId: characters.id, typeId: hero.id, extra: { [age]: "30", [arc]: "crecer" },
    }));
    expect(ana).toMatchObject({ type_id: hero.id, extra: { [age]: "30", [arc]: "crecer" }, surplus: [] });
    // Sin tipo, el campo del tipo no existe.
    await expectError(svc.createProjectEntity(user, book, create({
      name: "x", groupId: characters.id, extra: { [arc]: "1" },
    })), "invalid_extra");
  });

  it("cambiar de tipo: el valor sigue al campo de igual nombre y vuelve al regresar; lo demás sobra", async () => {
    const { user, book, characters } = await setup();
    const hero = await svc.createType(user, characters.id, "Protagonista");
    const villain = await svc.createType(user, characters.id, "Antagonista");
    const { keys: [arc, secret] } = await addFields(user, hero, ["Arco", "Secreto"], "Type");
    const { keys: [villainArc] } = await addFields(user, villain, ["arco"], "Type");
    const ana = await svc.createProjectEntity(user, book, create({
      name: "Ana", groupId: characters.id, typeId: hero.id, extra: { [arc]: "crecer", [secret]: "uno" },
    }));

    const turned = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, typeId: villain.id }));
    expect(turned.extra).toEqual({ [villainArc]: "crecer", [secret]: "uno" });
    expect(turned.surplus).toEqual([{ key: secret, label: "Secreto", builtin: null, type: "text" }]);
    const back = await svc.updateEntity(user, ana.id, patch({ baseVersion: 2, typeId: hero.id }));
    expect(back).toMatchObject({ extra: { [arc]: "crecer", [secret]: "uno" }, surplus: [] });
    const none = await svc.updateEntity(user, ana.id, patch({ baseVersion: 3, typeId: null }));
    expect(none.extra).toEqual({ [arc]: "crecer", [secret]: "uno" });
    expect(none.surplus.map((f) => f.label).sort()).toEqual(["Arco", "Secreto"]);
    // Un dato sobrante se puede borrar, no editar.
    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 4, extra: { [arc]: "otro" } })), "invalid_extra");
    const cleared = await svc.updateEntity(user, ana.id, patch({ baseVersion: 4, extra: { [arc]: null } }));
    expect(cleared.extra).toEqual({ [secret]: "uno" });
  });

  it("cambiar de grupo sin decir tipo deja la ficha sin tipo; grupo o tipo de otro libro no existen", async () => {
    const { user, book, characters, age } = await setup();
    const hero = await svc.createType(user, characters.id, "Protagonista");
    const things = await svc.createProjectGroup(user, book, "Objetos");
    const ana = await svc.createProjectEntity(user, book, create({
      name: "Ana", groupId: characters.id, typeId: hero.id, extra: { [age]: "30" },
    }));
    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 1, groupId: things.id, typeId: hero.id })),
      "not_found");
    const moved = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, groupId: things.id }));
    expect(moved).toMatchObject({ group_id: things.id, type_id: null, extra: { [age]: "30" } });
    expect(moved.surplus).toEqual([{ key: age, label: null, builtin: "age", type: "text" }]);

    const [foreign] = await groupsOf(user, await newBook(user));
    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 2, groupId: foreign.id })), "not_found");
    await expectError(svc.createProjectEntity(user, book, create({ name: "x", groupId: foreign.id })), "not_found");
  });

  it("renombrar conserva key y valores; quitar un campo no borra el valor y guarda su nombre", async () => {
    const { user, book, characters, age } = await setup();
    const ana = await svc.createProjectEntity(user, book, create({
      name: "Ana", groupId: characters.id, extra: { [age]: "30" },
    }));
    const [, ...others] = sent(characters.fields);
    const renamed = await svc.updateGroup(user, characters.id, tpl({
      baseVersion: 1, fields: [{ key: age, label: "Años", type: "long_text" }, ...others],
    }));
    expect(renamed.fields[0]).toEqual({ key: age, label: "Años", type: "long_text" });
    expect((await svc.getEntity(user, ana.id)).extra).toEqual({ [age]: "30" });

    await svc.updateGroup(user, characters.id, tpl({ baseVersion: 2, fields: others }));
    const after = await svc.getEntity(user, ana.id);
    expect(after).toMatchObject({ extra: { [age]: "30" }, version: 1 });
    expect(after.surplus).toEqual([{ key: age, label: "Años", builtin: null, type: "long_text" }]);
    // Una key borrada no se puede "revivir" desde el cliente.
    await expectError(svc.updateGroup(user, characters.id, tpl({
      baseVersion: 3, fields: [{ key: age, label: "x", type: "text" }],
    })), "invalid_template");
  });

  it("borrar un tipo deja sus fichas sin tipo, con sus valores y el nombre de cada campo", async () => {
    const { user, book, characters, age } = await setup();
    const hero = await svc.createType(user, characters.id, "Protagonista");
    const { keys: [arc, hisAge] } = await addFields(user, hero, ["Arco", "Edad real"], "Type");
    const ana = await svc.createProjectEntity(user, book, create({
      name: "Ana", groupId: characters.id, typeId: hero.id, extra: { [arc]: "crecer", [hisAge]: "31", [age]: "30" },
    }));
    expect(await svc.getGroupUsage(user, characters.id)).toEqual({
      entities: 1, types: { [hero.id]: 1 }, fields: { [age]: 1, [arc]: 1, [hisAge]: 1 },
    });

    await svc.deleteType(user, hero.id);
    const after = await svc.getEntity(user, ana.id);
    expect(after).toMatchObject({ type_id: null, version: 2, extra: { [arc]: "crecer", [hisAge]: "31", [age]: "30" } });
    expect(after.surplus.map((f) => f.label).sort()).toEqual(["Arco", "Edad real"]);
    expect((await groupsOf(user, book))[0].types).toEqual([]);
  });

  it("ordenar tipos, y bloqueo optimista de su plantilla", async () => {
    const { user, book, characters } = await setup();
    const one = await svc.createType(user, characters.id, "uno");
    const two = await svc.createType(user, characters.id, "dos");
    await svc.moveType(user, two.id, { afterId: null, beforeId: one.id });
    expect((await groupsOf(user, book))[0].types.map((t) => t.name)).toEqual(["dos", "uno"]);
    await svc.updateType(user, one.id, tpl({ baseVersion: 1, name: "tres" }));
    await expectError(svc.updateType(user, one.id, tpl({ baseVersion: 1, name: "x" })), "version_conflict",
      { currentVersion: 2 });
    await expectError(svc.updateType(user, two.id, tpl({ baseVersion: 1, name: "TRES" })), "duplicate_name");
  });
});

describe("copiar de otro libro", () => {
  it("añade lo que falta por nombre, con keys nuevas, sin fichas y sin quitar nada", async () => {
    const source = await setup();
    const { user } = source;
    const hero = await svc.createType(user, source.characters.id, "Protagonista");
    await addFields(user, hero, ["Arco"], "Type");
    await addFields(user, source.characters, ["Apodo"], "Group");
    const things = await svc.createProjectGroup(user, source.book, "Objetos");
    await addProjectEntity(svc, user, source.book, "Ana");

    const book = await newBook(user);
    const [mine] = await groupsOf(user, book);
    await addFields(user, mine, ["Miedos"], "Group");
    const groups = await svc.copyProjectGroups(user, book, source.book);

    expect(groups.map((g) => g.name ?? g.builtin)).toEqual(["characters", "Objetos"]);
    expect(groups[0].fields.map((f) => f.label ?? f.builtin))
      .toEqual(["age", "appearance", "personality", "origin", "Miedos", "Apodo"]);
    expect(groups[0].types).toMatchObject([{ name: "Protagonista", fields: [{ label: "Arco" }] }]);
    expect(groups[1].id).not.toBe(things.id);
    expect(await svc.listProjectEntities(user, book)).toEqual([]);
    // Repetirlo no cambia nada.
    expect(await svc.copyProjectGroups(user, book, source.book)).toEqual(groups);
  });

  it.each(["groups", "types", "fields"] as const)("si se pasaría el límite de %s no copia nada", async (limit) => {
    const source = await setup();
    const { user } = source;
    const book = await newBook(user);
    const [mine] = await groupsOf(user, book);
    await svc.createProjectGroup(user, source.book, "Antes"); // se copiaría si no fuera por el límite
    if (limit === "groups") {
      for (let i = 0; i < 19; i++) await svc.createProjectGroup(user, book, `g${i}`);
    } else if (limit === "types") {
      for (let i = 0; i < 20; i++) await svc.createType(user, mine.id, `t${i}`);
      await svc.createType(user, source.characters.id, "otro");
    } else {
      await addFields(user, mine, Array.from({ length: 46 }, (_, i) => `c${i}`), "Group");
      await addFields(user, source.characters, ["de más"], "Group");
    }
    const before = await groupsOf(user, book);
    await expectError(svc.copyProjectGroups(user, book, source.book), "limit_reached", { limit });
    expect(await groupsOf(user, book)).toEqual(before);
  });
});

describe("fichas", () => {
  it.each(["project", "series"] as const)("CRUD (%s)", async (owner) => {
    const user = await createUser();
    const ownerId = owner === "project" ? await newBook(user) : await createSeries(user);
    const [group] = owner === "project" ? await groupsOf(user, ownerId) : await svc.listSeriesGroups(user, ownerId);
    const add = owner === "project" ? svc.createProjectEntity : svc.createSeriesEntity;
    const list = owner === "project" ? svc.listProjectEntities : svc.listSeriesEntities;
    const [age] = group.fields.map((f) => f.key);

    const ana = await add(user, ownerId, create({ name: "Ana", groupId: group.id, extra: { [age]: "300" } }));
    expect(ana).toMatchObject({
      group_id: group.id, type_id: null, name: "Ana", extra: { [age]: "300" }, surplus: [], version: 1,
      project_id: owner === "project" ? ownerId : null, series_id: owner === "series" ? ownerId : null,
    });
    const v2 = await svc.updateEntity(user, ana.id, patch({ baseVersion: 1, name: "Ana María" }));
    expect(v2).toMatchObject({ version: 2, name: "Ana María", extra: { [age]: "300" } });
    expect(await svc.getEntity(user, ana.id)).toEqual(v2);
    await expectError(svc.updateEntity(user, ana.id, patch({ baseVersion: 1, name: "Pisada" })),
      "version_conflict", { currentVersion: 2 });

    await svc.deleteEntity(user, ana.id); // sin versión
    expect(await list(user, ownerId)).toEqual([]);
    await expectError(svc.getEntity(user, ana.id), "not_found");
    await expectError(svc.deleteEntity(user, ana.id), "not_found");
  });

  it("crear, editar y borrar una ficha no cambia updated_at del libro", async () => {
    const book = await newBook(alice);
    const stamp = async () =>
      (await books.listProjects(alice)).find((p) => p.id === book)!.updated_at.toISOString();
    const before = await stamp();
    const ana = await addProjectEntity(svc, alice, book, "Ana");
    await svc.updateEntity(alice, ana.id, patch({ baseVersion: 1, name: "Ana B" }));
    await svc.deleteEntity(alice, ana.id);
    expect(await stamp()).toBe(before);
  });

  it("jsonb guarda un arreglo y un objeto, no texto", async () => {
    const { user, book, characters, age } = await setup();
    await svc.createProjectEntity(user, book, create({ name: "x", groupId: characters.id, extra: { [age]: "1" } }));
    const [row] = await withUser(sql, user, (tx) => tx<{ f: string; e: string }[]>`
      SELECT (SELECT jsonb_typeof(fields) FROM sunwriter.entity_groups) AS f,
             (SELECT jsonb_typeof(extra) FROM sunwriter.entities) AS e`);
    expect(row).toEqual({ f: "array", e: "object" });
  });
});

describe("listados", () => {
  const names = (list: { name: string }[]) => list.map((e) => e.name);

  it("por grupo y orden por nombre; en un libro de saga son las fichas y grupos de la saga", async () => {
    const user = await createUser();
    const [series, otherSeries] = [await createSeries(user), await createSeries(user)];
    const [book, otherBook] = [await newBook(user), await newBook(user)];
    await sagas.addProject(user, series, book);
    const places = await svc.createSeriesGroup(user, series, "Sitios");

    for (const n of ["carla", "Beto"]) await addProjectEntity(svc, user, book, n);
    await svc.createProjectEntity(user, book, create({ name: "aldea", groupId: places.id }));
    await addSeriesEntity(svc, user, series, "Zoe");
    await addSeriesEntity(svc, user, otherSeries, "De otra saga");
    await addProjectEntity(svc, user, otherBook, "De otro libro");

    expect(await groupsOf(user, book)).toEqual(await svc.listSeriesGroups(user, series));
    expect(names(await svc.listProjectEntities(user, book))).toEqual(["aldea", "Beto", "carla", "Zoe"]);
    expect(await svc.listProjectEntities(user, book)).toEqual(await svc.listSeriesEntities(user, series));
    expect((await svc.listProjectEntities(user, book)).every((e) => e.series_id === series)).toBe(true);
    expect(names(await svc.listProjectEntities(user, book, places.id))).toEqual(["aldea"]);
    // Un grupo que no es de ese libro o saga no es un grupo vacío.
    const [other] = await groupsOf(user, otherBook);
    for (const id of [other.id, "00000000-0000-4000-8000-000000000000"]) {
      await expectError(svc.listProjectEntities(user, book, id), "not_found");
      await expectError(svc.listSeriesEntities(user, series, id), "not_found");
    }
    expect(names(await svc.listProjectEntities(user, otherBook))).toEqual(["De otro libro"]);
  });
});

describe("aislamiento entre autores", () => {
  it("lo ajeno responde not_found y queda intacto", async () => {
    const book = await newBook(alice);
    const series = await createSeries(alice);
    const inBook = await addProjectEntity(svc, alice, book, "Ana");
    const inSeries = await addSeriesEntity(svc, alice, series, "Eva");
    const [group] = await groupsOf(alice, book);
    await svc.createProjectGroup(alice, book, "Objetos");
    const type = await svc.createType(alice, group.id, "Protagonista");
    const snapshot = await groupsOf(alice, book);
    const bobBook = await newBook(bob);
    const [bobGroup] = await groupsOf(bob, bobBook);
    const bobEntity = await addProjectEntity(svc, bob, bobBook, "Bea");
    await svc.createProjectGroup(bob, bobBook, "Segundo"); // para que moveTo no choque antes con "último grupo"

    for (const { id } of [inBook, inSeries]) {
      await expectError(svc.getEntity(bob, id), "not_found");
      await expectError(svc.updateEntity(bob, id, patch({ baseVersion: 1, name: "Robada" })), "not_found");
      // Ni siquiera una versión equivocada revela que la ficha existe.
      await expectError(svc.updateEntity(bob, id, patch({ baseVersion: 9, name: "Robada" })), "not_found");
      await expectError(svc.deleteEntity(bob, id), "not_found");
    }
    const body = create({ name: "x", groupId: group.id });
    for (const attempt of [
      () => svc.listProjectEntities(bob, book),
      () => svc.listSeriesEntities(bob, series),
      () => svc.createProjectEntity(bob, book, body),
      () => svc.createSeriesEntity(bob, series, body),
      () => svc.createProjectEntity(bob, bobBook, body), // grupo ajeno en libro propio
      () => svc.updateEntity(bob, bobEntity.id, patch({ baseVersion: 1, groupId: group.id })),
      () => svc.updateEntity(bob, bobEntity.id, patch({ baseVersion: 1, typeId: type.id })),
      () => svc.listProjectGroups(bob, book),
      () => svc.listSeriesGroups(bob, series),
      () => svc.createProjectGroup(bob, book, "x"),
      () => svc.createSeriesGroup(bob, series, "x"),
      () => svc.getGroup(bob, group.id),
      () => svc.getGroupUsage(bob, group.id),
      () => svc.updateGroup(bob, group.id, tpl({ baseVersion: 1, name: "x" })),
      () => svc.moveGroup(bob, group.id, { afterId: null, beforeId: null }),
      () => svc.deleteGroup(bob, group.id),
      () => svc.deleteGroup(bob, bobGroup.id, group.id), // moveTo ajeno
      () => svc.createType(bob, group.id, "x"),
      () => svc.updateType(bob, type.id, tpl({ baseVersion: 1, name: "x" })),
      () => svc.moveType(bob, type.id, { afterId: null, beforeId: null }),
      () => svc.deleteType(bob, type.id),
      () => svc.copyProjectGroups(bob, bobBook, book),
      () => svc.copyProjectGroups(bob, book, bobBook),
    ]) {
      await expect(attempt(), String(attempt)).rejects.toMatchObject({ code: "not_found" });
    }

    expect(await svc.getEntity(alice, inBook.id)).toEqual(inBook);
    expect(await svc.getEntity(alice, inSeries.id)).toEqual(inSeries);
    expect(await groupsOf(alice, book)).toEqual(snapshot);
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
      const ana = await addProjectEntity(svc, alice, book, "Ana");
      // Se crean el capítulo II y el I; luego se mueve el II al principio.
      const one = await sceneMentioning(alice, book, "Uno", "s-uno", ana.id);
      const two = await sceneMentioning(alice, book, "Dos", "s-dos", ana.id);
      const extra = await books.createScene(alice, two.chapter.id, "s-dos-b");
      await books.saveContent(alice, extra.id, { content: mdoc(ana.id) as never, baseVersion: 1 });
      await books.moveChapter(alice, two.chapter.id, { afterId: null, beforeId: one.chapter.id });
      await books.moveScene(alice, extra.id, { afterId: null, beforeId: two.scene.id });

      const res = await svc.listEntityScenes(alice, ana.id);
      expect(res.entity).toEqual({
        id: ana.id, group_id: ana.group_id, type_id: null, name: "Ana", project_id: book, series_id: null,
      });
      expect(res.books).toHaveLength(1);
      expect(res.books[0]).toMatchObject({ id: book, title: "Novela" });
      expect(res.books[0].scenes).toEqual([
        { id: extra.id, title: "s-dos-b", synopsis: "", chapter: { id: two.chapter.id, title: "Dos", number: 1, numbering: null }, foundBy: ["mention"] },
        { id: two.scene.id, title: "s-dos", synopsis: "", chapter: { id: two.chapter.id, title: "Dos", number: 1, numbering: null }, foundBy: ["mention"] },
        { id: one.scene.id, title: "s-uno", synopsis: "", chapter: { id: one.chapter.id, title: "Uno", number: 2, numbering: null }, foundBy: ["mention"] },
      ]);
    });

    it("cada libro dice si se escribe sin escenas, también en una saga mezclada", async () => {
      const series = await createSeries(alice);
      const [b1, b2] = [await newBook(alice), await newBook(alice)];
      await put(alice, b1, "a0", series);
      await put(alice, b2, "a1", series);
      await books.updateProject(alice, b2, { without_scenes: true });
      const eva = await addSeriesEntity(svc, alice, series, "Eva");
      await sceneMentioning(alice, b1, "Uno", "s-uno", eva.id);
      await sceneMentioning(alice, b2, "Dos", "", eva.id);

      const res = await svc.listEntityScenes(alice, eva.id);
      expect(res.books.map((b) => [b.id, b.withoutScenes])).toEqual([[b1, false], [b2, true]]);
    });

    it("ficha de saga: un grupo por libro en el orden de la saga; los libros sin apariciones se omiten", async () => {
      const series = await createSeries(alice);
      const [b1, b2, b3] = [await newBook(alice), await newBook(alice), await newBook(alice)];
      // Orden de la saga distinto del de creación: b3, b1, b2.
      await put(alice, b3, "a0", series);
      await put(alice, b1, "a1", series);
      await put(alice, b2, "a2", series);
      const eva = await addSeriesEntity(svc, alice, series, "Eva");
      const s1 = await sceneMentioning(alice, b1, "I", "en b1", eva.id);
      await sceneMentioning(alice, b2, "I", "sin Eva");
      const s3 = await sceneMentioning(alice, b3, "I", "en b3", eva.id);

      const res = await svc.listEntityScenes(alice, eva.id);
      expect(res.entity).toMatchObject({ id: eva.id, project_id: null, series_id: series });
      expect(res.books.map((b) => [b.id, b.scenes.map((s) => s.id)])).toEqual([[b3, [s3.scene.id]], [b1, [s1.scene.id]]]);
    });

    it("404 si no existe o es de otro usuario; nunca devuelve escenas de otro usuario", async () => {
      const [aliceBook, bobBook] = [await newBook(alice), await newBook(bob)];
      const ana = await addProjectEntity(svc, alice, aliceBook, "Ana");
      const bea = await addProjectEntity(svc, bob, bobBook, "Bea");
      const mine = await sceneMentioning(alice, aliceBook, "I", "de Alice", ana.id);
      await sceneMentioning(bob, bobBook, "I", "de Bob", bea.id);

      await expectError(svc.listEntityScenes(bob, ana.id), "not_found");
      await expectError(svc.listEntityScenes(alice, "00000000-0000-4000-8000-000000000000"), "not_found");
      const res = await svc.listEntityScenes(alice, ana.id);
      expect(res.books.flatMap((b) => b.scenes.map((s) => s.id))).toEqual([mine.scene.id]);
      expect(JSON.stringify(await svc.listEntityScenes(bob, bea.id))).not.toContain(mine.scene.id);
    });
  });
});
