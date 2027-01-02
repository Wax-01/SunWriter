// Acceso a datos de la escaleta. Como en el manuscrito, todo recibe la transacción de withUser(): RLS filtra por
// dueño, así que no hay owner_id en los WHERE y lo ajeno "no existe".
//
// Orden de bloqueo de las escrituras: cerrojo de estructura, cerrojo de la escaleta del libro y luego las filas.
// - Editar un capítulo: capítulo y fichas, en ese orden, como al borrar el libro. No bloquea la fila del libro: crear
//   y restaurar escenas toman el capítulo y después el libro, y sería un interbloqueo.
// - Quitar columnas: libro y capítulos (por id). Quitar una con valores todavía puede cruzarse con crear o restaurar
//   una escena en uno de esos capítulos (ADR 0026, «Concurrencia»).
import type { TransactionSql } from "postgres";
import type { ChapterNumbering } from "../../lib/editor/chapter-label";
import type { OutlineColumn, OutlineEntity, OutlineGroup, OutlineScene, SynopsisResult } from "../../lib/outline/types";

type Tx = TransactionSql;

export type BookRow = {
  id: string; title: string; series_id: string | null; chapter_numbering: ChapterNumbering | null;
  without_scenes: boolean; outline_columns: OutlineColumn[]; outline_version: number;
};
export type ChapterRow = {
  id: string; project_id: string; title: string; numbered: boolean; description: string; story_date: string;
  outline_values: Record<string, string>; outline_version: number;
};
export type Link = { chapter_id: string; entity_id: string };

const CHAPTER = [
  "id", "project_id", "title", "numbered", "description", "story_date", "outline_values", "outline_version",
];

const json = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);

export async function getBook(tx: Tx, projectId: string): Promise<BookRow | null> {
  const [row] = await tx<BookRow[]>`
    SELECT id, title, series_id, chapter_numbering, without_scenes, outline_columns, outline_version
    FROM sunwriter.projects WHERE id = ${projectId}`;
  return row ?? null;
}

/**
 * Serializa, libro a libro, las escrituras de la escaleta que dependen de sus columnas: así no queda ningún valor de
 * una columna quitada. Se toma antes que cualquier fila. Usa la forma de dos claves de los cerrojos consultivos, que
 * no comparte espacio con los de una sola (migraciones, pruebas y estructura de fichas).
 */
export async function lockOutline(tx: Tx, projectId: string): Promise<void> {
  // El ::uuid::text iguala las mayúsculas: el mismo libro da siempre la misma clave.
  await tx`SELECT pg_advisory_xact_lock(727004, hashtext((${projectId}::uuid)::text))`;
}

// --- Lectura completa ---------------------------------------------------------------------

export async function listGroups(tx: Tx, book: BookRow): Promise<OutlineGroup[]> {
  const scope = book.series_id ? tx`series_id = ${book.series_id}` : tx`project_id = ${book.id}`;
  return tx<OutlineGroup[]>`SELECT id, name, builtin FROM sunwriter.entity_groups WHERE ${scope} ORDER BY position, id`;
}

export async function listEntities(tx: Tx, book: BookRow): Promise<OutlineEntity[]> {
  return tx<OutlineEntity[]>`
    SELECT id, group_id AS "groupId", type_id AS "typeId", name FROM sunwriter.entities
    WHERE project_id = ${book.id} OR series_id = ${book.series_id}
    ORDER BY lower(name), name, id`;
}

export async function listChapters(tx: Tx, projectId: string): Promise<ChapterRow[]> {
  return tx<ChapterRow[]>`
    SELECT ${tx(CHAPTER)} FROM sunwriter.live_chapters WHERE project_id = ${projectId} ORDER BY position`;
}

export async function listPlanned(tx: Tx, projectId: string): Promise<Link[]> {
  return tx<Link[]>`
    SELECT ce.chapter_id, ce.entity_id
    FROM sunwriter.chapter_entities ce
    JOIN sunwriter.live_chapters c ON c.id = ce.chapter_id
    JOIN sunwriter.entities e ON e.id = ce.entity_id
    WHERE c.project_id = ${projectId}
    ORDER BY lower(e.name), e.name, e.id`;
}

export async function listMentioned(tx: Tx, projectId: string): Promise<Link[]> {
  return tx<Link[]>`
    SELECT s.chapter_id, se.entity_id
    FROM sunwriter.scene_entities se
    JOIN sunwriter.live_scenes s ON s.id = se.scene_id
    JOIN sunwriter.entities e ON e.id = se.entity_id
    WHERE s.project_id = ${projectId}
    GROUP BY s.chapter_id, se.entity_id, e.name
    ORDER BY lower(e.name), e.name, se.entity_id`;
}

/** Sin el texto de las escenas. */
export async function listScenes(tx: Tx, projectId: string): Promise<(OutlineScene & { chapterId: string })[]> {
  return tx<(OutlineScene & { chapterId: string })[]>`
    SELECT id, chapter_id AS "chapterId", title, synopsis, synopsis_version AS "synopsisVersion"
    FROM sunwriter.live_scenes WHERE project_id = ${projectId} ORDER BY position`;
}

// --- Capítulo ------------------------------------------------------------------------------

export async function getChapter(tx: Tx, id: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`SELECT ${tx(CHAPTER)} FROM sunwriter.live_chapters WHERE id = ${id}`;
  return row ?? null;
}

export async function lockChapter(tx: Tx, id: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    SELECT ${tx(CHAPTER)} FROM sunwriter.live_chapters WHERE id = ${id} FOR NO KEY UPDATE`;
  return row ?? null;
}

/**
 * De esas fichas, las que el libro puede usar (suyas o de su saga), bloqueadas con FOR KEY SHARE: no se pueden
 * borrar hasta que termine la transacción.
 */
export async function lockUsableEntities(tx: Tx, projectId: string, ids: string[]): Promise<string[]> {
  if (ids.length === 0) return [];
  return (await tx<{ id: string }[]>`
    SELECT e.id FROM sunwriter.entities e
    WHERE e.id = ANY(${ids}::uuid[])
      AND (e.project_id = ${projectId}
           OR e.series_id = (SELECT series_id FROM sunwriter.projects WHERE id = ${projectId}))
    ORDER BY e.id
    FOR KEY SHARE OF e`).map((r) => r.id);
}

export async function updateChapter(
  tx: Tx, id: string, values: Pick<ChapterRow, "description" | "story_date" | "outline_values" | "outline_version">,
): Promise<ChapterRow> {
  const [row] = await tx<ChapterRow[]>`
    UPDATE sunwriter.live_chapters
    SET ${tx({ ...values, outline_values: json(tx, values.outline_values) })}
    WHERE id = ${id}
    RETURNING ${tx(CHAPTER)}`;
  return row;
}

export async function setPlanned(tx: Tx, chapterId: string, ids: string[]): Promise<void> {
  await tx`
    DELETE FROM sunwriter.chapter_entities
    WHERE chapter_id = ${chapterId} AND NOT (entity_id = ANY(${ids}::uuid[]))`;
  if (ids.length === 0) return;
  await tx`
    INSERT INTO sunwriter.chapter_entities (chapter_id, entity_id)
    SELECT ${chapterId}, v FROM unnest(${ids}::uuid[]) AS v
    ON CONFLICT DO NOTHING`;
}

export async function plannedOf(tx: Tx, chapterId: string): Promise<string[]> {
  return (await tx<{ entity_id: string }[]>`
    SELECT ce.entity_id FROM sunwriter.chapter_entities ce JOIN sunwriter.entities e ON e.id = ce.entity_id
    WHERE ce.chapter_id = ${chapterId}
    ORDER BY lower(e.name), e.name, e.id`).map((r) => r.entity_id);
}

// --- Columnas ------------------------------------------------------------------------------

/** En cuántos capítulos tiene valor cada una de esas keys, contando los de la papelera. */
export async function countColumnValues(
  tx: Tx, projectId: string, keys: string[],
): Promise<{ chapters: number; columns: { key: string; chapters: number }[] }> {
  const columns = await tx<{ key: string; chapters: number }[]>`
    SELECT k AS key, count(*)::int AS chapters
    FROM sunwriter.chapters c CROSS JOIN LATERAL jsonb_object_keys(c.outline_values) AS k
    WHERE c.project_id = ${projectId} AND k = ANY(${keys}::text[])
    GROUP BY k ORDER BY k`;
  const [{ chapters }] = await tx<{ chapters: number }[]>`
    SELECT count(*)::int AS chapters FROM sunwriter.chapters
    WHERE project_id = ${projectId} AND outline_values ?| ${keys}::text[]`;
  return { chapters, columns };
}

/** Borra los valores de esas columnas en todos los capítulos del libro, también los de la papelera. */
export async function removeColumnValues(tx: Tx, projectId: string, keys: string[]): Promise<void> {
  await tx`
    SELECT 1 FROM sunwriter.chapters
    WHERE project_id = ${projectId} AND outline_values ?| ${keys}::text[]
    ORDER BY id FOR NO KEY UPDATE`;
  await tx`
    UPDATE sunwriter.chapters SET outline_values = outline_values - ${keys}::text[]
    WHERE project_id = ${projectId} AND outline_values ?| ${keys}::text[]`;
}

export async function updateColumns(tx: Tx, projectId: string, columns: OutlineColumn[]): Promise<number> {
  const [row] = await tx<{ outline_version: number }[]>`
    UPDATE sunwriter.projects SET outline_columns = ${json(tx, columns)}, outline_version = outline_version + 1
    WHERE id = ${projectId}
    RETURNING outline_version`;
  return row.outline_version;
}

// --- Sinopsis ------------------------------------------------------------------------------

/** Bloqueo optimista: null si la escena no existe o su versión no es baseVersion. */
export async function updateSynopsis(
  tx: Tx, sceneId: string, baseVersion: number, synopsis: string,
): Promise<SynopsisResult | null> {
  // La versión se sube aquí además de en el disparador, que no la cambia si el texto es el mismo.
  const [row] = await tx<SynopsisResult[]>`
    UPDATE sunwriter.live_scenes SET synopsis = ${synopsis}, synopsis_version = synopsis_version + 1
    WHERE id = ${sceneId} AND synopsis_version = ${baseVersion}
    RETURNING id, synopsis, synopsis_version AS "synopsisVersion"`;
  return row ?? null;
}

export async function currentSynopsisVersion(tx: Tx, sceneId: string): Promise<number | null> {
  const [row] = await tx<{ synopsis_version: number }[]>`
    SELECT synopsis_version FROM sunwriter.live_scenes WHERE id = ${sceneId}`;
  return row?.synopsis_version ?? null;
}

// --- Salida de una saga --------------------------------------------------------------------

/** Quita de lo planeado del libro las fichas que no son suyas: las de la saga que acaba de dejar. */
export async function removeForeignPlans(tx: Tx, projectId: string): Promise<void> {
  await tx`
    DELETE FROM sunwriter.chapter_entities ce
    USING sunwriter.chapters c, sunwriter.entities e
    WHERE c.id = ce.chapter_id AND e.id = ce.entity_id
      AND c.project_id = ${projectId} AND e.project_id IS DISTINCT FROM ${projectId}::uuid`;
}
