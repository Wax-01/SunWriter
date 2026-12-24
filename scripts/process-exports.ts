// npm run exports:process — procesa la cola de exportación contra la BD de .env.local, como GET /api/jobs/process.
// Variable: DATABASE_URL (rol sunwriter_app; no se usa el rol dueño).
import postgres from "postgres";
import { createExportProcessor } from "../src/server/exports/processor";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("Falta DATABASE_URL (copia .env.example a .env.local).");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
createExportProcessor({ sql })
  .processQueue()
  .then((summary) => {
    console.log("[exports]", summary);
    if (summary.errors > 0) process.exitCode = 1;
  })
  .catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => sql.end());
