// Casos de uso de la exportación que pide la persona: encolar, consultar, listar y descargar. Convertir es del
// procesador (processor.ts).
import type { Sql, TransactionSql } from "postgres";
import { hit, peekHits, type Limit } from "../auth/rate-limit";
import { withUser } from "../db/with-user";
import { getProject } from "../manuscript/repository";
import * as repo from "./repository";

export type ExportErrorCode =
  | "not_found" | "rate_limited" | "export_not_ready" | "export_failed" | "export_expired";

export class ExportError extends Error {
  constructor(readonly code: ExportErrorCode, message: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

/** Exportaciones por usuario y día (la ventana se reinicia a medianoche UTC). */
export const EXPORT_LIMIT: Limit = { max: 20, windowSeconds: 24 * 60 * 60 };

const notFound = (what: string) => new ExportError("not_found", `${what} no encontrado.`);

function toExport(row: repo.ExportJobRow) {
  return {
    id: row.id,
    projectId: row.project_id,
    format: row.format,
    locale: row.locale,
    includeAuthor: row.include_author,
    status: row.status,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
    expiresAt: row.expires_at,
    error: row.error_code === null ? null : { code: row.error_code },
    downloadable: row.status === "done" && !row.expired,
  };
}

export type ExportView = ReturnType<typeof toExport>;

export function createExportService({ sql, limit = EXPORT_LIMIT }: { sql: Sql; limit?: Limit }) {
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(sql, userId, fn);

  /**
   * Suma al límite dentro de la misma transacción que crea el trabajo (pedir otra conexión teniendo una abierta
   * podría agotar el pool). rate_limits no es de app_user: se vuelve al rol de la app, así que debe ser lo último.
   * Si se pasa, el error deshace el trabajo.
   */
  async function consumeLimit(tx: TransactionSql, userId: string) {
    await tx`SET LOCAL ROLE NONE`;
    const key = `export:user:${userId}`;
    if ((await hit(tx, key, limit)) > limit.max) {
      const { retryAfterSeconds } = await peekHits(tx, key, limit);
      throw new ExportError("rate_limited", "Llegaste al máximo de exportaciones de hoy.", retryAfterSeconds);
    }
  }

  return {
    /** Si ya hay uno igual en curso, devuelve ese sin gastar el límite. `ownerId` es para lanzar el proceso. */
    enqueue: (userId: string, projectId: string, options: repo.ExportOptions) =>
      as(userId, async (tx) => {
        if (!(await getProject(tx, projectId))) throw notFound("Libro");
        // Dos vueltas: el que estaba en curso puede terminar justo entre el INSERT y la lectura.
        for (let i = 0; i < 2; i++) {
          const active = await repo.findActiveJob(tx, projectId, options);
          if (active) return toExport(active);
          const created = await repo.insertJob(tx, projectId, options);
          if (created) {
            await consumeLimit(tx, userId);
            return toExport(created);
          }
        }
        throw new Error("No se pudo encolar la exportación.");
      }),

    list: (userId: string, projectId: string) =>
      as(userId, async (tx) => {
        if (!(await getProject(tx, projectId))) throw notFound("Libro");
        return (await repo.listJobs(tx, projectId)).map(toExport);
      }),

    get: (userId: string, exportId: string) =>
      as(userId, async (tx) => {
        const row = await repo.getJob(tx, exportId);
        if (!row) throw notFound("Exportación");
        return toExport(row);
      }),

    download: (userId: string, exportId: string) =>
      as(userId, async (tx) => {
        const row = await repo.getJobFile(tx, exportId);
        if (!row) throw notFound("Exportación");
        if (row.status === "failed") throw new ExportError("export_failed", "La exportación falló. Pide otra.");
        if (row.status !== "done" || !row.file) {
          throw new ExportError("export_not_ready", "La exportación todavía no está lista.");
        }
        if (row.expired) throw new ExportError("export_expired", "El archivo venció. Pide otra exportación.");
        return { file: row.file, format: row.format, locale: row.locale, title: row.title };
      }),
  };
}

export type ExportService = ReturnType<typeof createExportService>;
