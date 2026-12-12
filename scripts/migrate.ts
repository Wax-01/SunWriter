// npm run db:migrate — aplica db/migrations/*.sql con el rol dueño.
// Variables: MIGRATION_DATABASE_URL (obligatoria) y APP_ROLE_PASSWORD (opcional).
import { runMigrations } from "../src/server/db/migrate";

const ownerUrl = process.env.MIGRATION_DATABASE_URL;
if (!ownerUrl) {
  console.error("Falta MIGRATION_DATABASE_URL (copia .env.example a .env.local).");
  process.exit(1);
}

runMigrations({ ownerUrl, appRolePassword: process.env.APP_ROLE_PASSWORD, log: console.log })
  .then((applied) => console.log(applied.length ? `Listo: ${applied.length} migración(es).` : "Sin migraciones pendientes."))
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
