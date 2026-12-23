// npm run maintenance — la misma limpieza que GET /api/cron/maintenance, contra la BD de .env.local.
// Variable: DATABASE_URL (rol sunwriter_app; no se usa el rol dueño).
import postgres from "postgres";
import { runMaintenance } from "../src/server/maintenance/service";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL (copia .env.example a .env.local).");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
runMaintenance({ sql })
  .then((report) => {
    if (!report.ok) process.exitCode = 1;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
