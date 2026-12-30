// La migración 0013 sobre datos del esquema anterior: los libros quedan «con escenas» y conservan su fecha, y el
// disparador de fechas de las escenas sigue como estaba, con la excepción de app.keep_scene_dates.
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
const withDatabase = (url: string, database: string) => {
  const u = new URL(url);
  u.pathname = `/${database}`;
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

/** Una BD con el esquema anterior a la 0013: un libro con un capítulo y una escena, con fechas fijas. */
let databases = 0;
async function oldDatabase() {
  const name = `${baseName}_m0013_${++databases}`;
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  cleanups.push(() => admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

  const before = await mkdtemp(path.join(os.tmpdir(), "sw-migrations-"));
  cleanups.push(() => rm(before, { recursive: true, force: true }));
  for (const file of await readdir(MIGRATIONS)) {
    if (file < "0013") await copyFile(path.join(MIGRATIONS, file), path.join(before, file));
  }
  const url = withDatabase(ownerDbUrl, name);
  await migrate(url, before);
  const db = postgres(url, { max: 1, onnotice: () => {} });
  cleanups.push(() => db.end());

  const [{ id: owner }] = await db<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash) VALUES ('m0013@example.com', 'Autora', 'x') RETURNING id`;
  const [{ id: project }] = await db<{ id: string }[]>`
    INSERT INTO sunwriter.projects (owner_id, title, chapter_numbering, updated_at)
    VALUES (${owner}, 'Libro', 'roman', ${UPDATED}) RETURNING id`;
  const [{ id: chapter }] = await db<{ id: string }[]>`
    INSERT INTO sunwriter.chapters (owner_id, project_id, title, position) VALUES (${owner}, ${project}, 'Uno', 'a0')
    RETURNING id`;
  const [{ id: scene }] = await db<{ id: string }[]>`
    INSERT INTO sunwriter.scenes (owner_id, project_id, chapter_id, title, position, updated_at)
    VALUES (${owner}, ${project}, ${chapter}, '', 'a0', ${UPDATED}) RETURNING id`;
  return { url, db, scene };
}

describe("migración 0013", () => {
  it("deja los libros con escenas sin cambiar fechas y conserva la regla de fechas de las escenas", async () => {
    const { url, db, scene } = await oldDatabase();
    expect(await migrate(url)).toContain("0013_without_scenes.sql");

    const [book] = await db<{ without_scenes: boolean; updated_at: Date }[]>`
      SELECT without_scenes, updated_at FROM sunwriter.projects`;
    expect([book.without_scenes, book.updated_at.toISOString()]).toEqual([false, UPDATED]);
    const updatedAt = async () =>
      (await db<{ updated_at: Date }[]>`SELECT updated_at FROM sunwriter.scenes WHERE id = ${scene}`)[0].updated_at
        .toISOString();
    expect(await updatedAt()).toBe(UPDATED);

    // Renombrar una ficha reescribe content_text sin subir la versión: no es editar.
    await db`UPDATE sunwriter.scenes SET content_text = 'Nombre nuevo' WHERE id = ${scene}`;
    expect(await updatedAt()).toBe(UPDATED);

    // Con el ajuste de la transacción, poner el título tampoco cambia la fecha.
    await db.begin(async (tx) => {
      await tx`SELECT set_config('app.keep_scene_dates', 'on', true)`;
      await tx`UPDATE sunwriter.scenes SET title = 'Uno' WHERE id = ${scene}`;
    });
    expect(await updatedAt()).toBe(UPDATED);

    // El ajuste era local: en la misma conexión, renombrar vuelve a cambiarla.
    await db`UPDATE sunwriter.scenes SET title = 'Otro' WHERE id = ${scene}`;
    expect(await updatedAt()).not.toBe(UPDATED);

    await db`ALTER TABLE sunwriter.scenes DISABLE TRIGGER scenes_touch`;
    await db`UPDATE sunwriter.scenes SET updated_at = ${UPDATED} WHERE id = ${scene}`;
    await db`ALTER TABLE sunwriter.scenes ENABLE TRIGGER scenes_touch`;
    // Escribir sube la versión y cambia la fecha.
    await db`UPDATE sunwriter.scenes SET content_text = 'Texto', version = version + 1 WHERE id = ${scene}`;
    expect(await updatedAt()).not.toBe(UPDATED);
  }, 60_000);

  it("admite la numeración de solo número sin cambiar la que había", async () => {
    const { url, db } = await oldDatabase();
    const numbering = async () =>
      (await db<{ chapter_numbering: string }[]>`SELECT chapter_numbering FROM sunwriter.projects`)[0].chapter_numbering;
    await expect(db`UPDATE sunwriter.projects SET chapter_numbering = 'arabic_plain'`).rejects.toThrow();
    await migrate(url);
    expect(await numbering()).toBe("roman");

    for (const value of ["arabic_plain", "roman_plain", "arabic", "roman", "none"]) {
      await db`UPDATE sunwriter.projects SET chapter_numbering = ${value}`;
      expect(await numbering()).toBe(value);
    }
    await expect(db`UPDATE sunwriter.projects SET chapter_numbering = 'griegos'`).rejects.toThrow();
  }, 60_000);
});
