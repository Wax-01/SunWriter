// La migración 0011 sobre datos del esquema anterior. Cada caso crea su propia BD, la deja como estaba antes
// de la 0011, la llena y aplica el resto.
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres, { type Sql } from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createEntityService } from "../entities/service";
import { runMigrations } from "./migrate";

const SETUP_LOCK_ID = 727_002; // el de test/integration-setup.ts: las migraciones tocan roles globales
const MIGRATIONS = path.join(process.cwd(), "db", "migrations");

const ownerDbUrl = inject("ownerDbUrl");
const baseName = new URL(ownerDbUrl).pathname.slice(1);
const withDatabase = (url: string, database: string, user?: { name: string; password: string }) => {
  const u = new URL(url);
  u.pathname = `/${database}`;
  if (user) Object.assign(u, { username: user.name, password: user.password });
  return u.toString();
};

const admin = postgres(withDatabase(ownerDbUrl, "postgres"), { max: 1, onnotice: () => {} });
const cleanups: (() => Promise<unknown>)[] = [];
afterAll(async () => {
  for (const cleanup of cleanups.reverse()) await cleanup();
  await admin.end();
});

async function migrate(url: string, migrationsDir = MIGRATIONS) {
  await admin`SELECT pg_advisory_lock(${SETUP_LOCK_ID})`;
  try {
    return await runMigrations({ ownerUrl: url, migrationsDir });
  } finally {
    await admin`SELECT pg_advisory_unlock(${SETUP_LOCK_ID})`;
  }
}

/** Una BD nueva con el esquema anterior a la 0011. Devuelve su URL de superusuario. */
async function oldDatabase(suffix: string): Promise<{ name: string; url: string; db: Sql }> {
  const name = `${baseName}_${suffix}`;
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  cleanups.push(() => admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

  const before = await mkdtemp(path.join(os.tmpdir(), "sw-migrations-"));
  cleanups.push(() => rm(before, { recursive: true, force: true }));
  for (const file of await readdir(MIGRATIONS)) {
    if (file < "0011") await copyFile(path.join(MIGRATIONS, file), path.join(before, file));
  }
  const url = withDatabase(ownerDbUrl, name);
  await migrate(url, before);
  const db = postgres(url, { max: 1, onnotice: () => {} });
  cleanups.push(() => db.end());
  return { name, url, db };
}

const WEAPON = "f_arma000000";
const FEARS = "f_miedos0000";
const ORPHAN = "f_huerfana00";
const CLIMATE = "f_clima00000";
const UPDATED = "2026-01-02T03:04:05.000Z";

type Values = Record<string, unknown>;

async function seed(db: Sql) {
  const id = async (table: string, row: Values): Promise<string> =>
    (await db<{ id: string }[]>`INSERT INTO ${db("sunwriter." + table)} ${db(row as never)} RETURNING id`)[0].id;
  const user = (tag: string) => id("users", { email: `mig-${tag}@example.com`, name: "Autora", password_hash: "x" });
  const a = await user("a");
  const b = await user("b");
  const series = await id("series", { owner_id: a, name: "Saga" });
  const emptySeries = await id("series", { owner_id: b, name: "Vacía" });
  const book = (owner: string, title: string, position?: string) => id("projects", {
    owner_id: owner, title, series_id: position ? series : null, series_position: position ?? null,
  });
  const one = await book(a, "Uno", "a0");
  const two = await book(a, "Dos", "a1");
  const loose = await book(a, "Suelto");
  const harbour = await book(a, "Puertos");
  const bobBook = await book(b, "De B");

  const template = (owner: string, kind: string, fields: { key: string; label: string; type: string }[]) =>
    db`INSERT INTO sunwriter.entity_templates (owner_id, kind, fields) VALUES (${owner}, ${kind}, ${db.json(fields)})`;
  await template(a, "character", [
    { key: WEAPON, label: "Arma", type: "text" }, { key: FEARS, label: "Miedos", type: "long_text" },
  ]);
  await template(a, "place", []); // sin campos: no está personalizada
  await template(b, "place", [{ key: CLIMATE, label: "Clima", type: "text" }]);

  const entity = async (owner: string, scope: Values, kind: string, name: string, values: Values = {}, extra = {}) =>
    id("entities", { owner_id: owner, ...scope, kind, name, ...values, extra: db.json(extra), updated_at: UPDATED });
  const entities = {
    eva: await entity(a, { series_id: series }, "character", "Eva", { age: "300" }, { [WEAPON]: "Arco", [ORPHAN]: "viejo" }),
    ana: await entity(a, { project_id: one }, "character", "Ana",
      { age: "unos 30", appearance: "Alta «ñ» 🌅", personality: "Terca", origin: "Norte" }, { [FEARS]: "el mar" }),
    port: await entity(a, { project_id: two }, "place", "Puerto", { description: "Con niebla" }),
    beto: await entity(a, { project_id: loose }, "character", "Beto"),
    // Un valor en una columna que su tipo no usa: la API no lo permitía, pero no se puede perder.
    lamp: await entity(a, { project_id: harbour }, "place", "Faro", { description: "Alto", age: "12" }),
    bea: await entity(b, { project_id: bobBook }, "character", "Bea", { origin: "Sur" }),
  };

  const scene = async (project: string, title: string, mentions: string[], deleted = false) => {
    const chapter = await id("chapters", { owner_id: a, project_id: project, title, position: title });
    const content = {
      type: "doc",
      content: [{ type: "paragraph", content: mentions.map((m) => ({ type: "mention", attrs: { id: m, label: "x" } })) }],
    };
    const sceneId = await id("scenes", {
      owner_id: a, project_id: project, chapter_id: chapter, title, position: "a0", content: db.json(content),
      deleted_at: deleted ? new Date() : null,
    });
    for (const entityId of mentions) {
      await db`INSERT INTO sunwriter.scene_entities (owner_id, scene_id, entity_id) VALUES (${a}, ${sceneId}, ${entityId})`;
    }
    return sceneId;
  };
  const sceneOne = await scene(one, "a0", [entities.ana, entities.eva]);
  await scene(two, "a1", [entities.port], true); // en la papelera

  return { a, b, series, emptySeries, one, two, loose, harbour, bobBook, entities, sceneOne };
}

type Field = { key: string; label: string | null; builtin?: string; type: string };
type Group = {
  id: string; project_id: string | null; series_id: string | null; builtin: string; name: string | null;
  position: string; fields: Field[];
};

const snapshot = (db: Sql) => Promise.all([
  db`SELECT id, project_id, series_id, name, description, age, appearance, personality, origin, extra, version,
            updated_at FROM sunwriter.entities ORDER BY id`,
  db`SELECT scene_id, entity_id FROM sunwriter.scene_entities ORDER BY scene_id, entity_id`,
]);

async function check(db: Sql, data: Awaited<ReturnType<typeof seed>>, mentionsBefore: unknown) {
  const { a, series, emptySeries, one, two, loose, harbour, bobBook, entities } = data;
  const groups = await db<Group[]>`SELECT * FROM sunwriter.entity_groups ORDER BY position`;
  const of = (scope: string) => groups.filter((g) => g.project_id === scope || g.series_id === scope);

  expect(of(series).map((g) => g.builtin)).toEqual(["characters", "places"]);
  expect(of(loose).map((g) => g.builtin)).toEqual(["characters"]); // la plantilla de lugares de A está vacía
  expect(of(harbour).map((g) => g.builtin)).toEqual(["characters", "places"]);
  // B personalizó la de lugares: "Lugares" en todos sus libros y sagas, aunque no tenga lugares.
  expect(of(bobBook).map((g) => g.builtin)).toEqual(["characters", "places"]);
  expect(of(emptySeries).map((g) => g.builtin)).toEqual(["characters", "places"]);
  expect([...of(one), ...of(two)]).toEqual([]); // los libros de saga no tienen grupos propios
  expect(groups.every((g) => g.name === null)).toBe(true);

  const labels = (g: Group) => g.fields.map((f) => f.label ?? f.builtin);
  for (const scope of [series, loose, harbour]) {
    expect(labels(of(scope)[0])).toEqual(["age", "appearance", "personality", "origin", "Arma", "Miedos"]);
  }
  expect(labels(of(bobBook)[1])).toEqual(["description", "Clima"]);
  // Claves nuevas y distintas en cada saga o libro.
  const keys = groups.flatMap((g) => g.fields.map((f) => f.key));
  expect(new Set(keys).size).toBe(keys.length);
  for (const key of keys) expect([WEAPON, FEARS, CLIMATE]).not.toContain(key);

  const rows = await db<{
    id: string; project_id: string | null; series_id: string | null; group_id: string; type_id: string | null;
    extra: Record<string, string>; version: number; updated_at: Date;
  }[]>`SELECT * FROM sunwriter.entities`;
  expect(rows.map((r) => r.id).sort()).toEqual(Object.values(entities).sort());
  for (const row of rows) {
    expect([row.version, row.updated_at.toISOString(), row.type_id]).toEqual([1, UPDATED, null]);
  }
  const retired = await db<{ key: string; builtin: string; label: string | null; owner_id: string }[]>`
    SELECT * FROM sunwriter.entity_retired_fields`;
  /** Los valores de una ficha, por el nombre de su campo. */
  const named = (entityId: string) => {
    const row = rows.find((r) => r.id === entityId)!;
    const fields = groups.find((g) => g.id === row.group_id)!.fields;
    return Object.fromEntries(Object.entries(row.extra).map(([key, value]) => {
      const f = fields.find((x) => x.key === key) ?? retired.find((x) => x.key === key);
      return [f ? (f.label ?? f.builtin) : key, value];
    }));
  };
  expect(named(entities.eva)).toEqual({ age: "300", Arma: "Arco", [ORPHAN]: "viejo" });
  expect(named(entities.ana)).toEqual(
    { age: "unos 30", appearance: "Alta «ñ» 🌅", personality: "Terca", origin: "Norte", Miedos: "el mar" });
  expect(named(entities.port)).toEqual({ description: "Con niebla" });
  expect(named(entities.beto)).toEqual({});
  expect(named(entities.lamp)).toEqual({ description: "Alto", age: "12" });
  expect(named(entities.bea)).toEqual({ origin: "Sur" });
  expect(retired).toMatchObject([{ owner_id: a, builtin: "age", label: null }]);

  // Las fichas de los libros de saga pasan a la saga.
  for (const entityId of [entities.ana, entities.port, entities.eva]) {
    expect(rows.find((r) => r.id === entityId)).toMatchObject({ series_id: series, project_id: null });
  }
  expect(rows.find((r) => r.id === entities.bea)).toMatchObject({ project_id: bobBook });
  expect(await db`SELECT scene_id, entity_id FROM sunwriter.scene_entities ORDER BY scene_id, entity_id`)
    .toEqual(mentionsBefore);

  const [gone] = await db<{ templates: string | null; columns: number }[]>`
    SELECT to_regclass('sunwriter.entity_templates')::text AS templates,
           (SELECT count(*)::int FROM information_schema.columns
            WHERE table_schema = 'sunwriter' AND table_name = 'entities'
              AND column_name IN ('kind', 'description', 'age', 'appearance', 'personality', 'origin')) AS columns`;
  expect(gone).toEqual({ templates: null, columns: 0 });
  const unforced = await db`
    SELECT relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE nspname = 'sunwriter' AND relkind = 'r' AND relname <> 'schema_migrations'
      AND NOT (relrowsecurity AND relforcerowsecurity)`;
  expect(unforced).toEqual([]);
}

/** Con el rol de la app: las apariciones siguen y cada quien ve solo lo suyo. */
async function checkAsApp(database: string, data: Awaited<ReturnType<typeof seed>>) {
  const app = postgres(withDatabase(inject("appDbUrl"), database), { onnotice: () => {} });
  try {
    const service = createEntityService({ sql: app });
    const res = await service.listEntityScenes(data.a, data.entities.ana);
    expect(res.books.flatMap((x) => x.scenes.map((s) => [s.id, s.foundBy]))).toEqual([[data.sceneOne, ["mention"]]]);
    expect((await service.listProjectEntities(data.a, data.one)).map((e) => e.name)).toEqual(["Ana", "Eva", "Puerto"]);
    await expect(service.getEntity(data.b, data.entities.ana)).rejects.toMatchObject({ code: "not_found" });
  } finally {
    await app.end();
  }
}

describe("migración 0011", () => {
  it("conserva ids, valores, menciones y apariciones, y reparte las plantillas", async () => {
    const { name, url, db } = await oldDatabase("m0011");
    const data = await seed(db);
    const [, mentions] = await snapshot(db);

    expect(await migrate(url)).toContain("0011_entity_groups.sql");

    await check(db, data, mentions);
    await checkAsApp(name, data);
  }, 60_000);

  it("funciona con un dueño sujeto a RLS, como en Supabase", async () => {
    const { name, url, db } = await oldDatabase("m0011_rls");
    const data = await seed(db);
    const [, mentions] = await snapshot(db);

    const owner = { name: `sw_mig_${randomBytes(6).toString("hex")}`, password: randomBytes(16).toString("hex") };
    await admin.unsafe(`CREATE ROLE ${owner.name} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${owner.password}'`);
    // Se ejecuta al final (orden inverso): antes hay que borrar la BD donde el rol tiene objetos.
    cleanups.unshift(() => admin.unsafe(`DROP ROLE IF EXISTS ${owner.name}`));
    await admin.unsafe(`GRANT CREATE ON DATABASE ${name} TO ${owner.name}`);
    await db.unsafe(`ALTER SCHEMA sunwriter OWNER TO ${owner.name}`);
    // Tablas y vistas: en Supabase todo es del mismo dueño, y las migraciones posteriores reemplazan vistas.
    for (const { relname, relkind } of await db<{ relname: string; relkind: string }[]>`
      SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'sunwriter' AND c.relkind IN ('r', 'v')`) {
      await db.unsafe(`ALTER ${relkind === "v" ? "VIEW" : "TABLE"} sunwriter.${relname} OWNER TO ${owner.name}`);
    }
    const ownerUrl = withDatabase(url, name, owner);
    const restricted = postgres(ownerUrl, { max: 1, onnotice: () => {} });
    try {
      // La prueba solo vale si ese dueño, de entrada, no ve ninguna ficha.
      expect(await restricted`SELECT id FROM sunwriter.entities`).toHaveLength(0);
    } finally {
      await restricted.end();
    }

    expect(await migrate(ownerUrl)).toContain("0011_entity_groups.sql");

    await check(db, data, mentions);
    await checkAsApp(name, data);
  }, 60_000);

  it("si un valor no coincide al comparar, no se aplica nada", async () => {
    const { url, db } = await oldDatabase("m0011_fail");
    await seed(db);
    // Sabotaje: cada vez que la migración reescribe los valores de una ficha, se cuela uno.
    await db.unsafe(`
      CREATE FUNCTION sunwriter.sabotage() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.extra IS DISTINCT FROM OLD.extra THEN NEW.extra := NEW.extra || '{"f_sabotaje00": "x"}'; END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER sabotage BEFORE UPDATE ON sunwriter.entities FOR EACH ROW EXECUTE FUNCTION sunwriter.sabotage();`);
    const before = await snapshot(db);

    await expect(migrate(url)).rejects.toThrow("los valores de las fichas no coinciden");

    expect(await snapshot(db)).toEqual(before);
    const [state] = await db<{ groups: string | null; templates: number; applied: number; forced: boolean }[]>`
      SELECT to_regclass('sunwriter.entity_groups')::text AS groups,
             (SELECT count(*)::int FROM sunwriter.entity_templates) AS templates,
             (SELECT count(*)::int FROM sunwriter.schema_migrations WHERE name LIKE '0011%') AS applied,
             (SELECT relforcerowsecurity FROM pg_class WHERE oid = 'sunwriter.entities'::regclass) AS forced`;
    expect(state).toEqual({ groups: null, templates: 3, applied: 0, forced: true });
  }, 60_000);
});
