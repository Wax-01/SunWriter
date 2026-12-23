// SQL de la cola de exportación. Salvo las dos funciones del final de la sección "Sin identidad", todo recibe la
// transacción de withUser(): RLS filtra por dueño, así que no hay owner_id en los WHERE y lo ajeno "no existe".
import type { Sql, TransactionSql } from "postgres";
import type { ExportFormat, ExportLocale } from "./format";

type Tx = TransactionSql;

export type ExportStatus = "pending" | "processing" | "done" | "failed";
export type ExportOptions = { format: ExportFormat; locale: ExportLocale; includeAuthor: boolean };
export type ExportJobRow = {
  id: string; project_id: string; format: ExportFormat; locale: ExportLocale; include_author: boolean;
  status: ExportStatus; attempts: number; error_code: string | null;
  created_at: Date; finished_at: Date | null; expires_at: Date | null;
  /** Calculado con el reloj de la BD. */
  expired: boolean;
};

// Nunca incluye file: solo lo lee la descarga.
const columns = (tx: Tx) => tx`
  id, project_id, format, locale, include_author, status, attempts, error_code, created_at, finished_at, expires_at,
  COALESCE(expires_at <= now(), false) AS expired`;

export async function getJob(tx: Tx, id: string): Promise<ExportJobRow | null> {
  const [row] = await tx<ExportJobRow[]>`SELECT ${columns(tx)} FROM sunwriter.export_jobs WHERE id = ${id}`;
  return row ?? null;
}

export async function listJobs(tx: Tx, projectId: string): Promise<ExportJobRow[]> {
  return tx<ExportJobRow[]>`
    SELECT ${columns(tx)} FROM sunwriter.export_jobs WHERE project_id = ${projectId} ORDER BY created_at DESC, id`;
}

export async function findActiveJob(tx: Tx, projectId: string, o: ExportOptions): Promise<ExportJobRow | null> {
  const [row] = await tx<ExportJobRow[]>`
    SELECT ${columns(tx)} FROM sunwriter.export_jobs
    WHERE project_id = ${projectId} AND format = ${o.format} AND locale = ${o.locale}
      AND include_author = ${o.includeAuthor} AND status IN ('pending', 'processing')`;
  return row ?? null;
}

/**
 * null si ya hay uno igual en curso (índice export_jobs_active_key). Si otra transacción lo está creando, espera
 * a que termine.
 */
export async function insertJob(tx: Tx, projectId: string, o: ExportOptions): Promise<ExportJobRow | null> {
  const [row] = await tx<ExportJobRow[]>`
    INSERT INTO sunwriter.export_jobs (project_id, format, locale, include_author)
    VALUES (${projectId}, ${o.format}, ${o.locale}, ${o.includeAuthor})
    ON CONFLICT (project_id, format, locale, include_author) WHERE status IN ('pending', 'processing') DO NOTHING
    RETURNING ${columns(tx)}`;
  return row ?? null;
}

export async function getJobFile(tx: Tx, id: string) {
  const [row] = await tx<(ExportJobRow & { file: Buffer | null; title: string })[]>`
    SELECT j.id, j.format, j.locale, j.status, j.file, p.title, COALESCE(j.expires_at <= now(), false) AS expired
    FROM sunwriter.export_jobs j JOIN sunwriter.projects p ON p.id = j.project_id
    WHERE j.id = ${id}`;
  return row ?? null;
}

// --- Procesamiento -----------------------------------------------------------------------

/** Un trabajo que lleva demasiado en 'processing' es de un proceso que murió. */
const stale = (tx: Tx | Sql, staleSeconds: number) =>
  tx`status = 'processing' AND started_at < now() - make_interval(secs => ${staleSeconds})`;

/** El proceso murió en el último intento: ya no se reintenta. */
export async function failExhaustedJob(
  tx: Tx, id: string, o: { staleSeconds: number; maxAttempts: number; ttlSeconds: number },
): Promise<boolean> {
  const r = await tx`
    UPDATE sunwriter.export_jobs
    SET status = 'failed', error_code = 'interrupted', finished_at = now(),
        expires_at = now() + make_interval(secs => ${o.ttlSeconds})
    WHERE id = ${id} AND ${stale(tx, o.staleSeconds)} AND attempts >= ${o.maxAttempts}`;
  return r.count === 1;
}

/** Toma el trabajo y suma un intento. SKIP LOCKED: si otro proceso lo está tomando, este no espera ni lo repite. */
export async function claimJob(
  tx: Tx, id: string, o: { staleSeconds: number; maxAttempts: number },
): Promise<ExportJobRow | null> {
  const [row] = await tx<ExportJobRow[]>`
    UPDATE sunwriter.export_jobs SET status = 'processing', started_at = now(), attempts = attempts + 1
    WHERE id = (
      SELECT id FROM sunwriter.export_jobs
      WHERE id = ${id} AND attempts < ${o.maxAttempts} AND (status = 'pending' OR (${stale(tx, o.staleSeconds)}))
      FOR UPDATE SKIP LOCKED
    )
    RETURNING ${columns(tx)}`;
  return row ?? null;
}

// Las tres siguientes exigen el mismo intento: un proceso lento al que ya se le quitó el trabajo no pisa al otro.
const ownAttempt = (tx: Tx, id: string, attempt: number) =>
  tx`id = ${id} AND status = 'processing' AND attempts = ${attempt}`;

export async function completeJob(tx: Tx, id: string, attempt: number, file: Buffer, ttlSeconds: number) {
  const r = await tx`
    UPDATE sunwriter.export_jobs
    SET status = 'done', file = ${file}, finished_at = now(), expires_at = now() + make_interval(secs => ${ttlSeconds})
    WHERE ${ownAttempt(tx, id, attempt)}`;
  return r.count === 1;
}

export async function failJob(tx: Tx, id: string, attempt: number, errorCode: string, ttlSeconds: number) {
  const r = await tx`
    UPDATE sunwriter.export_jobs
    SET status = 'failed', error_code = ${errorCode}, finished_at = now(),
        expires_at = now() + make_interval(secs => ${ttlSeconds})
    WHERE ${ownAttempt(tx, id, attempt)}`;
  return r.count === 1;
}

export async function retryJob(tx: Tx, id: string, attempt: number) {
  const r = await tx`UPDATE sunwriter.export_jobs SET status = 'pending' WHERE ${ownAttempt(tx, id, attempt)}`;
  return r.count === 1;
}

// --- Sin identidad (sunwriter_app): solo las columnas de la cola ------------------------

/** Trabajos de cualquier cuenta que hay que mirar, los más antiguos primero. */
export async function listQueue(sql: Sql, staleSeconds: number, limit: number) {
  return sql<{ id: string; owner_id: string }[]>`
    SELECT id, owner_id FROM sunwriter.export_jobs
    WHERE status = 'pending' OR (${stale(sql, staleSeconds)})
    ORDER BY created_at, id LIMIT ${limit}`;
}

export async function deleteExpiredJobs(sql: Sql): Promise<number> {
  return (await sql`DELETE FROM sunwriter.export_jobs WHERE expires_at <= now()`).count;
}
