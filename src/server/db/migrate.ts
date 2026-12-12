// Ejecutor de migraciones SQL, mínimo a propósito: el SQL es la fuente de verdad del esquema
// (roles, RLS, triggers y FK compuestas se expresan mejor en SQL que en un ORM).
//  - Cada archivo se aplica en su propia transacción: o entra entero o no entra.
//  - Se guarda un checksum: editar una migración ya aplicada es un error, no un cambio silencioso.
//  - Un advisory lock evita que dos ejecuciones simultáneas (p. ej. CI y local) se pisen.
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

const LOCK_ID = 727_001; // número arbitrario que identifica "migraciones de SunWriter"

export type MigrateOptions = {
  /** URL del rol dueño (el que crea tablas y roles). Nunca la que usa la app. */
  ownerUrl: string;
  migrationsDir?: string;
  /** Si viene, da LOGIN y esta contraseña a sunwriter_app (local, CI o al preparar Supabase). */
  appRolePassword?: string;
  log?: (msg: string) => void;
};

export async function runMigrations(opts: MigrateOptions): Promise<string[]> {
  const dir = opts.migrationsDir ?? path.join(process.cwd(), "db", "migrations");
  const log = opts.log ?? (() => {});
  const sql = postgres(opts.ownerUrl, { max: 1, onnotice: () => {} });
  const applied: string[] = [];
  try {
    await sql`SELECT pg_advisory_lock(${LOCK_ID})`;
    await sql`CREATE SCHEMA IF NOT EXISTS sunwriter`;
    await sql`
      CREATE TABLE IF NOT EXISTS sunwriter.schema_migrations (
        name       text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`;
    const done = new Map(
      (await sql<{ name: string; checksum: string }[]>`SELECT name, checksum FROM sunwriter.schema_migrations`).map(
        (r) => [r.name, r.checksum],
      ),
    );

    const files = (await readdir(dir)).filter((f) => /^\d{4}_.+\.sql$/.test(f)).sort();
    for (const file of files) {
      const body = await readFile(path.join(dir, file), "utf8");
      const checksum = createHash("sha256").update(body).digest("hex");
      const previous = done.get(file);
      if (previous) {
        if (previous !== checksum) {
          throw new Error(`La migración ${file} ya se aplicó y su contenido cambió. Crea una migración nueva.`);
        }
        continue;
      }
      await sql.begin(async (tx) => {
        await tx.unsafe(body); // sin parámetros: protocolo simple, admite varias sentencias
        await tx`INSERT INTO sunwriter.schema_migrations (name, checksum) VALUES (${file}, ${checksum})`;
      });
      applied.push(file);
      log(`aplicada ${file}`);
    }

    if (opts.appRolePassword) {
      // ALTER ROLE no admite parámetros ($1): format('%L') hace el escapado en el servidor.
      const [{ stmt }] = await sql<{ stmt: string }[]>`
        SELECT format('ALTER ROLE sunwriter_app WITH LOGIN PASSWORD %L', ${opts.appRolePassword}::text) AS stmt`;
      await sql.unsafe(stmt);
      log("sunwriter_app: LOGIN y contraseña actualizados");
    }
    return applied;
  } finally {
    await sql`SELECT pg_advisory_unlock(${LOCK_ID})`.catch(() => {});
    await sql.end();
  }
}
