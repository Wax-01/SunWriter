// Prepara una BD limpia para las pruebas de integración: la borra, la crea y aplica las migraciones.
// Las pruebas reciben dos URLs: la de la app (sunwriter_app, como en producción) y la del dueño.
import postgres from "postgres";
import type { TestProject } from "vitest/node";
import { runMigrations } from "../src/server/db/migrate";

declare module "vitest" {
  interface ProvidedContext {
    appDbUrl: string;
    ownerDbUrl: string;
  }
}

const TEST_DB = "sunwriter_test";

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
  const base = process.env.MIGRATION_DATABASE_URL;
  const appPassword = process.env.APP_ROLE_PASSWORD;
  if (!base || !appPassword) {
    throw new Error("Faltan MIGRATION_DATABASE_URL y APP_ROLE_PASSWORD (ver .env.example). ¿Está corriendo `docker compose up -d db`?");
  }

  const admin = postgres(withDatabase(base, "postgres"), { max: 1, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${TEST_DB} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${TEST_DB}`);
  } finally {
    await admin.end();
  }

  const ownerUrl = withDatabase(base, TEST_DB);
  await runMigrations({ ownerUrl, appRolePassword: appPassword });

  const appUrl = new URL(ownerUrl);
  appUrl.username = "sunwriter_app";
  appUrl.password = appPassword;
  project.provide("appDbUrl", appUrl.toString());
  project.provide("ownerDbUrl", ownerUrl);
}
