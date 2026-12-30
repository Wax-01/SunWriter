// La migración 0012 sobre datos del esquema anterior: los libros con capítulos quedan con título propio, sin
// cambiar su fecha, y la vista de capítulos vivos gana las columnas nuevas.
import { randomBytes } from "node:crypto";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import postgres from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";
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

const UPDATED = "2026-01-02T03:04:05.000Z";

/** Una BD con el esquema anterior a la 0012 y tres libros: con capítulos, con uno en la papelera y vacío. */
async function oldDatabase(suffix: string) {
  const name = `${baseName}_${suffix}`;
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  cleanups.push(() => admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

  const before = await mkdtemp(path.join(os.tmpdir(), "sw-migrations-"));
  cleanups.push(() => rm(before, { recursive: true, force: true }));
  for (const file of await readdir(MIGRATIONS)) {
    if (file < "0012") await copyFile(path.join(MIGRATIONS, file), path.join(before, file));
  }
  const url = withDatabase(ownerDbUrl, name);
  await migrate(url, before);
  const db = postgres(url, { max: 1, onnotice: () => {} });
  cleanups.push(() => db.end());

  const [{ id: owner }] = await db<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash) VALUES ('m0012@example.com', 'Autora', 'x') RETURNING id`;
  const book = async (title: string, chapter?: { deleted: boolean }) => {
    const [{ id }] = await db<{ id: string }[]>`
      INSERT INTO sunwriter.projects (owner_id, title, updated_at) VALUES (${owner}, ${title}, ${UPDATED}) RETURNING id`;
    if (chapter) {
      await db`
        INSERT INTO sunwriter.chapters (owner_id, project_id, title, position, deleted_at)
        VALUES (${owner}, ${id}, 'Uno', 'a0', ${chapter.deleted ? new Date() : null})`;
    }
  };
  await book("Con capítulos", { deleted: false });
  await book("En la papelera", { deleted: true });
  await book("Vacío");
  return { name, url, db };
}

type Db = Awaited<ReturnType<typeof oldDatabase>>["db"];

async function check(db: Db) {
  const books = await db<{ title: string; chapter_numbering: string | null; ask: boolean; updated_at: Date }[]>`
    SELECT title, chapter_numbering, ask_chapter_description AS ask, updated_at FROM sunwriter.projects ORDER BY title`;
  expect(await db`SELECT DISTINCT title_font, title_size, title_align FROM sunwriter.projects`)
    .toEqual([{ title_font: null, title_size: null, title_align: null }]);
  expect(books.map((b) => [b.title, b.chapter_numbering, b.ask, b.updated_at.toISOString()])).toEqual([
    ["Con capítulos", "none", true, UPDATED],
    ["En la papelera", "none", true, UPDATED],
    ["Vacío", null, true, UPDATED],
  ]);
  expect(await db`SELECT title, description, numbered FROM sunwriter.live_chapters`)
    .toEqual([{ title: "Uno", description: "", numbered: true }]);
  // FORCE se repone y el disparador de fechas sigue activo.
  const [state] = await db<{ forced: boolean; trigger: string }[]>`
    SELECT bool_and(relforcerowsecurity) AS forced,
           (SELECT tgenabled::text FROM pg_trigger WHERE tgname = 'projects_touch') AS trigger
    FROM pg_class WHERE oid IN ('sunwriter.projects'::regclass, 'sunwriter.chapters'::regclass)`;
  expect(state).toEqual({ forced: true, trigger: "O" });
}

describe("migración 0012", () => {
  it("marca con título propio los libros que ya tienen capítulos, sin cambiar su fecha", async () => {
    const { url, db } = await oldDatabase("m0012");
    expect(await migrate(url)).toContain("0012_chapter_numbering.sql");
    await check(db);
  }, 60_000);

  it("funciona con un dueño sujeto a RLS, como en Supabase", async () => {
    const { name, url, db } = await oldDatabase("m0012_rls");
    const owner = { name: `sw_mig_${randomBytes(6).toString("hex")}`, password: randomBytes(16).toString("hex") };
    await admin.unsafe(`CREATE ROLE ${owner.name} LOGIN NOSUPERUSER NOBYPASSRLS PASSWORD '${owner.password}'`);
    // Se ejecuta al final (orden inverso): antes hay que borrar la BD donde el rol tiene objetos.
    cleanups.unshift(() => admin.unsafe(`DROP ROLE IF EXISTS ${owner.name}`));
    await admin.unsafe(`GRANT CREATE ON DATABASE ${name} TO ${owner.name}`);
    await db.unsafe(`ALTER SCHEMA sunwriter OWNER TO ${owner.name}`);
    for (const { relname, relkind } of await db<{ relname: string; relkind: string }[]>`
      SELECT c.relname, c.relkind FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'sunwriter' AND c.relkind IN ('r', 'v')`) {
      await db.unsafe(`ALTER ${relkind === "v" ? "VIEW" : "TABLE"} sunwriter.${relname} OWNER TO ${owner.name}`);
    }

    expect(await migrate(withDatabase(url, name, owner))).toContain("0012_chapter_numbering.sql");
    await check(db);
  }, 60_000);
});
