// Acceso a datos de las sagas (SQL directo). Como en el manuscrito, todo corre dentro de withUser():
// RLS filtra por dueño, así que no hay owner_id en ningún WHERE y lo ajeno simplemente "no existe".
import type { TransactionSql } from "postgres";

type Tx = TransactionSql;

export type SeriesRow = { id: string; name: string; created_at: Date; updated_at: Date; project_count: number };
export type SeriesBookRow = { id: string; title: string; series_position: string; created_at: Date; updated_at: Date };
export type MembershipRow = { id: string; title: string; series_id: string | null; series_position: string | null };

// --- Sagas -------------------------------------------------------------------------------

export async function listSeries(tx: Tx): Promise<SeriesRow[]> {
  return tx<SeriesRow[]>`
    SELECT s.id, s.name, s.created_at, s.updated_at, count(p.id)::int AS project_count
    FROM sunwriter.series s LEFT JOIN sunwriter.projects p ON p.series_id = s.id
    GROUP BY s.id ORDER BY s.created_at, s.id`;
}

export async function getSeries(tx: Tx, id: string): Promise<SeriesRow | null> {
  const [row] = await tx<SeriesRow[]>`
    SELECT s.id, s.name, s.created_at, s.updated_at,
           (SELECT count(*)::int FROM sunwriter.projects p WHERE p.series_id = s.id) AS project_count
    FROM sunwriter.series s WHERE s.id = ${id}`;
  return row ?? null;
}

export async function insertSeries(tx: Tx, name: string): Promise<SeriesRow> {
  const [row] = await tx<SeriesRow[]>`
    INSERT INTO sunwriter.series (name) VALUES (${name})
    RETURNING id, name, created_at, updated_at, 0 AS project_count`;
  return row;
}

export async function renameSeries(tx: Tx, id: string, name: string): Promise<boolean> {
  return (await tx`UPDATE sunwriter.series SET name = ${name} WHERE id = ${id}`).count === 1;
}

export async function deleteSeries(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.series WHERE id = ${id}`).count === 1;
}

/**
 * Bloquea la saga mientras cambia su contenido: altas y movimientos simultáneos se serializan y no
 * calculan la misma clave. Devuelve el id tal como está en la BD (en minúsculas), o null si no existe.
 */
export async function lockSeries(tx: Tx, id: string): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`SELECT id FROM sunwriter.series WHERE id = ${id} FOR NO KEY UPDATE`;
  return row?.id ?? null;
}

/** Marca la saga como modificada. */
export async function touchSeries(tx: Tx, id: string): Promise<void> {
  await tx`UPDATE sunwriter.series SET updated_at = now() WHERE id = ${id}`;
}

// --- Libros de una saga ------------------------------------------------------------------

export async function listSeriesBooks(tx: Tx, seriesId: string): Promise<SeriesBookRow[]> {
  return tx<SeriesBookRow[]>`
    SELECT id, title, series_position, created_at, updated_at FROM sunwriter.projects
    WHERE series_id = ${seriesId} ORDER BY series_position, id`;
}

export async function getMembership(tx: Tx, projectId: string): Promise<MembershipRow | null> {
  const [row] = await tx<MembershipRow[]>`
    SELECT id, title, series_id, series_position FROM sunwriter.projects WHERE id = ${projectId}`;
  return row ?? null;
}

/**
 * Id del primer libro de la saga después de afterPosition (o el primero de todos si es null), sin contar
 * excludeId. null si no hay ninguno.
 */
export async function nextSeriesBookId(
  tx: Tx, seriesId: string, excludeId: string, afterPosition: string | null,
): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.projects
    WHERE series_id = ${seriesId} AND id <> ${excludeId}
      AND (${afterPosition}::text IS NULL OR series_position > ${afterPosition}::text)
    ORDER BY series_position LIMIT 1`;
  return row?.id ?? null;
}

export async function lastSeriesPosition(tx: Tx, seriesId: string): Promise<string | null> {
  const [row] = await tx<{ series_position: string }[]>`
    SELECT series_position FROM sunwriter.projects
    WHERE series_id = ${seriesId} ORDER BY series_position DESC LIMIT 1`;
  return row?.series_position ?? null;
}

/**
 * Mete en la saga un libro SUELTO. La condición series_id IS NULL resuelve la carrera "el mismo libro a
 * dos sagas a la vez": la segunda transacción la reevalúa tras esperar y no actualiza nada (null).
 */
export async function addToSeries(tx: Tx, projectId: string, seriesId: string, position: string): Promise<MembershipRow | null> {
  const [row] = await tx<MembershipRow[]>`
    UPDATE sunwriter.projects SET series_id = ${seriesId}, series_position = ${position}
    WHERE id = ${projectId} AND series_id IS NULL
    RETURNING id, title, series_id, series_position`;
  return row ?? null;
}

export async function removeFromSeries(tx: Tx, projectId: string, seriesId: string): Promise<boolean> {
  const r = await tx`
    UPDATE sunwriter.projects SET series_id = NULL, series_position = NULL
    WHERE id = ${projectId} AND series_id = ${seriesId}`;
  return r.count === 1;
}

export async function setSeriesPosition(tx: Tx, projectId: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.projects SET series_position = ${position} WHERE id = ${projectId}`;
}
