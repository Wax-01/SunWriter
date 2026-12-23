// Limpieza periódica de lo vencido (ADR 0009). Corre como sunwriter_app, sin permisos de dueño.
// Sin "server-only": también la usa scripts/maintenance.ts.
import type { Sql } from "postgres";
import { deleteOldWindows } from "../auth/rate-limit";
import { deleteExpiredDemoUsers, deleteExpiredSessions, listUserIds } from "../auth/repository";
import { withUser } from "../db/with-user";
import { deleteExpiredJobs } from "../exports/repository";
import { purgeExpiredTrash } from "../manuscript/repository";
import { TRASH_RETENTION_DAYS } from "../manuscript/service";

export type MaintenanceTask = "demoUsers" | "sessions" | "rateLimitWindows" | "exports" | "trash";

export type MaintenanceReport = {
  ok: boolean;
  /** Filas borradas por cada tarea (en trash, capítulos y escenas; lo que cae en cascada no cuenta). */
  deleted: Record<MaintenanceTask, number>;
  /** Tareas que fallaron, del todo o en parte. El detalle va al registro del servidor. */
  failed: MaintenanceTask[];
};

export async function runMaintenance({ sql }: { sql: Sql }): Promise<MaintenanceReport> {
  const deleted: MaintenanceReport["deleted"] = { demoUsers: 0, sessions: 0, rateLimitWindows: 0, exports: 0, trash: 0 };
  const failed: MaintenanceTask[] = [];

  async function task(name: MaintenanceTask, run: () => Promise<void>) {
    try {
      await run();
    } catch (err) {
      failed.push(name);
      console.error(`[maintenance] falló ${name}`, err);
    }
  }

  await task("demoUsers", async () => { deleted.demoUsers = await deleteExpiredDemoUsers(sql); });
  await task("sessions", async () => { deleted.sessions = await deleteExpiredSessions(sql); });
  await task("rateLimitWindows", async () => { deleted.rateLimitWindows = await deleteOldWindows(sql); });
  await task("exports", async () => { deleted.exports = await deleteExpiredJobs(sql); });
  // La última: recorre todas las cuentas y es la que puede tardar.
  await task("trash", async () => {
    const retentionSeconds = TRASH_RETENTION_DAYS * 24 * 60 * 60;
    let errors = 0;
    let firstError: unknown;
    for (const userId of await listUserIds(sql)) {
      try {
        deleted.trash += await withUser(sql, userId, (tx) => purgeExpiredTrash(tx, retentionSeconds));
      } catch (err) {
        if (errors++ === 0) firstError = err; // que falle una cuenta no detiene a las demás
      }
    }
    if (errors > 0) throw new Error(`No se pudo limpiar la papelera de ${errors} cuenta(s).`, { cause: firstError });
  });

  console.log("[maintenance] borrado", deleted, failed.length ? { failed } : "");
  return { ok: failed.length === 0, deleted, failed };
}
