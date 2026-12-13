// Prepara una BD limpia para las pruebas de integración: la borra, la crea y aplica las migraciones.
// Las pruebas reciben dos URLs: la de la app (sunwriter_app, como en producción) y la del dueño.
import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { runMigrations } from "../src/server/db/migrate";
import { resolveTestDbName } from "../src/server/db/test-db-name";

declare module "vitest" {
  interface ProvidedContext {
    appDbUrl: string;
    ownerDbUrl: string;
  }
}

// Los advisory locks son por BD, pero los roles que crean y alteran las migraciones son globales:
// este lock, tomado en la BD `postgres`, serializa la preparación entre ejecuciones simultáneas.
const SETUP_LOCK_ID = 727_002; // 727_001 es el de migrate.ts

function withDatabase(url: string, database: string): string {
  const u = new URL(url);
  u.pathname = `/${database}`;
  return u.toString();
}

export default async function setup(project: TestProject) {
  try {
    process.loadEnvFile(".env.local");
  } catch {
    // En CI las variables llegan por el entorno.
  }
  const testDb = resolveTestDbName(process.env.TEST_DB_NAME);
  const base = process.env.MIGRATION_DATABASE_URL;
  const appPassword = process.env.APP_ROLE_PASSWORD;
  if (!base || !appPassword) {
    throw new Error("Faltan MIGRATION_DATABASE_URL y APP_ROLE_PASSWORD (ver .env.example). ¿Está corriendo `docker compose up -d db`?");
  }

  const ownerUrl = withDatabase(base, testDb);
  const admin = postgres(withDatabase(base, "postgres"), { max: 1, onnotice: () => {} });
  try {
    await admin`SELECT pg_advisory_lock(${SETUP_LOCK_ID})`;
    await admin.unsafe(`DROP DATABASE IF EXISTS ${testDb} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${testDb}`);
    await runMigrations({ ownerUrl, appRolePassword: appPassword });
  } finally {
    await admin`SELECT pg_advisory_unlock(${SETUP_LOCK_ID})`.catch(() => {});
    await admin.end();
  }

  const appUrl = new URL(ownerUrl);
  appUrl.username = "sunwriter_app";
  appUrl.password = appPassword;
  project.provide("appDbUrl", appUrl.toString());
  project.provide("ownerDbUrl", ownerUrl);
}
