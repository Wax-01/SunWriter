// Acceso a datos del manuscrito (SQL directo). Todas las funciones reciben la transacción de
// withUser(): RLS ya filtra por dueño, así que aquí no aparece owner_id en ningún WHERE, y una fila
// ajena simplemente "no existe" (se responde 404, sin revelar que existe).
import type { TransactionSql } from "postgres";
import type { ChapterNumbering, TitleAlign } from "../../lib/editor/chapter-label";
import type { Preferences } from "../preferences/schemas";
import type { DocNode } from "./content";

type Tx = TransactionSql;

/** Formato de los títulos de capítulo del libro; null es «como hasta ahora». */
export type TitleStyle = {
  title_font: Preferences["sheetFont"] | null; title_size: Preferences["sheetFontSize"] | null; title_align: TitleAlign | null;
};
export type ProjectRow = TitleStyle & {
  id: string; title: string; series_id: string | null; chapter_numbering: ChapterNumbering | null;
  ask_chapter_description: boolean; without_scenes: boolean; created_at: Date; updated_at: Date;
};
export type ChapterRow = {
  id: string; project_id: string; title: string; description: string; numbered: boolean; position: string;
};
export type ProjectPatch = Partial<TitleStyle> & {
  title?: string; chapter_numbering?: ChapterNumbering; ask_chapter_description?: boolean; without_scenes?: boolean;
};
export type ChapterPatch = { title?: string; description?: string; numbered?: boolean };
export type SceneMetaRow = {
  id: string; project_id: string; chapter_id: string; title: string; synopsis: string;
  position: string; version: number; word_count: number; updated_at: Date;
};
export type SceneRow = SceneMetaRow & { content: DocNode };
export type VersionMetaRow = { id: string; scene_id: string; kind: "auto" | "manual"; created_at: Date };
export type VersionRow = VersionMetaRow & { content: DocNode };
export type DeletedChapterRow = ChapterRow & { deleted_at: Date };
export type DeletedSceneRow = {
  id: string; project_id: string; chapter_id: string; position: string; deleted_at: Date; deleted_with_chapter: boolean;
};
/** Vecino de un movimiento: se lee de la tabla (no de la vista) para distinguir "borrado" de "no existe". */
export type NeighborRow = { id: string; parent_id: string; position: string; deleted: boolean };

// Palabras del texto plano derivado; en SQL para no traer el contenido completo solo para contar.
// La misma regla que `countWords`: solo cuenta lo que tenga alguna letra o cifra. Estos cinco espacios separan
// palabras en JavaScript y no en Postgres (el primero es habitual al pegar de Word): se cambian antes por un espacio.
const WORD_COUNT = `regexp_count(translate(s.content_text, E'\\u00A0\\u1680\\u2007\\u202F\\uFEFF', '     '), '\\S*[[:alnum:]]\\S*')`;

const PROJECT_COLUMNS =
  "id, title, series_id, chapter_numbering, ask_chapter_description, without_scenes, title_font, title_size, title_align, created_at, updated_at";
const CHAPTER_COLUMNS = "id, project_id, title, description, numbered, position";

/**
 * El número del capítulo `c` entre los vivos de su libro (null si está «sin número»): sale del orden, no se guarda.
 * Se usa como columna en una consulta que ya tenga `live_chapters c`.
 */
export const CHAPTER_NUMBER = `CASE WHEN c.numbered THEN (
  SELECT count(*)::int FROM sunwriter.live_chapters n
  WHERE n.project_id = c.project_id AND n.numbered AND n.position <= c.position) END`;

// JSONB: se envía con tx.json(). Ojo: JSON.stringify(doc) + ::jsonb en postgres.js v4 guarda un
// *string* JSON (no el objeto); lo detectaron las pruebas de integración.
const json = (tx: Tx, doc: DocNode) => tx.json(doc as unknown as Parameters<Tx["json"]>[0]);

// Lo borrado se excluye por las vistas live_chapters / live_scenes (security_invoker: la RLS sigue siendo la de
// las tablas). Todas las lecturas y escrituras normales pasan por ellas; solo borrar, restaurar, la papelera y la
// limpieza usan las tablas. Así olvidar el filtro en una consulta nueva es difícil (ADR 0008).

// --- Libros ----------------------------------------------------------------------------

export async function listProjects(tx: Tx): Promise<ProjectRow[]> {
  return tx<ProjectRow[]>`
    SELECT ${tx.unsafe(PROJECT_COLUMNS)} FROM sunwriter.projects ORDER BY updated_at DESC`;
}

export async function getProject(tx: Tx, id: string): Promise<ProjectRow | null> {
  const [row] = await tx<ProjectRow[]>`
    SELECT ${tx.unsafe(PROJECT_COLUMNS)} FROM sunwriter.projects WHERE id = ${id}`;
  return row ?? null;
}

export async function insertProject(tx: Tx, title: string): Promise<ProjectRow> {
  const [row] = await tx<ProjectRow[]>`
    INSERT INTO sunwriter.projects (title) VALUES (${title})
    RETURNING ${tx.unsafe(PROJECT_COLUMNS)}`;
  return row;
}

/** Solo cambia lo que viene en `patch`, que trae al menos un campo. */
export async function updateProject(tx: Tx, id: string, patch: ProjectPatch): Promise<ProjectRow | null> {
  const [row] = await tx<ProjectRow[]>`
    UPDATE sunwriter.projects SET ${tx(patch)} WHERE id = ${id}
    RETURNING ${tx.unsafe(PROJECT_COLUMNS)}`;
  return row ?? null;
}

export async function deleteProject(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.projects WHERE id = ${id}`).count === 1;
}

/** Marca el libro como modificado (orden de la lista "recientes"). */
export async function touchProject(tx: Tx, id: string): Promise<void> {
  await tx`UPDATE sunwriter.projects SET updated_at = now() WHERE id = ${id}`;
}

// --- Capítulos -------------------------------------------------------------------------

export async function listChapters(tx: Tx, projectId: string): Promise<ChapterRow[]> {
  return tx<ChapterRow[]>`
    SELECT ${tx.unsafe(CHAPTER_COLUMNS)} FROM sunwriter.live_chapters
    WHERE project_id = ${projectId} ORDER BY position`;
}

export async function getChapter(tx: Tx, id: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    SELECT ${tx.unsafe(CHAPTER_COLUMNS)} FROM sunwriter.live_chapters WHERE id = ${id}`;
  return row ?? null;
}

/**
 * Bloquea la fila del padre mientras se calcula una posición nueva: dos altas o movimientos simultáneos
 * en el mismo libro/capítulo se serializan y no calculan la misma clave. FOR NO KEY UPDATE no bloquea
 * las comprobaciones de FK (KEY SHARE) de otras transacciones, solo a otro FOR NO KEY UPDATE / UPDATE.
 */
export async function lockProject(tx: Tx, id: string): Promise<boolean> {
  return (await tx`SELECT id FROM sunwriter.projects WHERE id = ${id} FOR NO KEY UPDATE`).length === 1;
}

export async function lockChapter(tx: Tx, id: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    SELECT ${tx.unsafe(CHAPTER_COLUMNS)} FROM sunwriter.live_chapters WHERE id = ${id} FOR NO KEY UPDATE`;
  return row ?? null;
}

/** Capítulo vecino, vivo o borrado (null si no existe o es ajeno). */
export async function getChapterNeighbor(tx: Tx, id: string): Promise<NeighborRow | null> {
  const [row] = await tx<NeighborRow[]>`
    SELECT id, project_id AS parent_id, position, deleted_at IS NOT NULL AS deleted
    FROM sunwriter.chapters WHERE id = ${id}`;
  return row ?? null;
}

/**
 * Id del primer capítulo vivo del libro después de afterPosition (o el primero de todos si es null), sin contar
 * excludeId. null si no hay ninguno.
 */
export async function nextChapterId(
  tx: Tx, projectId: string, excludeId: string, afterPosition: string | null,
): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.live_chapters
    WHERE project_id = ${projectId} AND id <> ${excludeId}
      AND (${afterPosition}::text IS NULL OR position > ${afterPosition}::text)
    ORDER BY position LIMIT 1`;
  return row?.id ?? null;
}

export async function lastChapterPosition(tx: Tx, projectId: string): Promise<string | null> {
  const [row] = await tx<{ position: string }[]>`
    SELECT position FROM sunwriter.live_chapters WHERE project_id = ${projectId} ORDER BY position DESC LIMIT 1`;
  return row?.position ?? null;
}

export async function insertChapter(
  tx: Tx, c: { projectId: string; title: string; description: string; position: string },
): Promise<ChapterRow> {
  const [row] = await tx<ChapterRow[]>`
    INSERT INTO sunwriter.chapters (project_id, title, description, position)
    VALUES (${c.projectId}, ${c.title}, ${c.description}, ${c.position})
    RETURNING ${tx.unsafe(CHAPTER_COLUMNS)}`;
  return row;
}

/** Solo cambia lo que viene en `patch`, que trae al menos un campo. */
export async function updateChapter(tx: Tx, id: string, patch: ChapterPatch): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    UPDATE sunwriter.live_chapters SET ${tx(patch)} WHERE id = ${id} RETURNING ${tx.unsafe(CHAPTER_COLUMNS)}`;
  return row ?? null;
}

export async function setChapterPosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.live_chapters SET position = ${position} WHERE id = ${id}`;
}

/** Marca el capítulo como borrado. null si no existe, es ajeno o ya estaba borrado. */
export async function markChapterDeleted(tx: Tx, id: string): Promise<Date | null> {
  const [row] = await tx<{ deleted_at: Date }[]>`
    UPDATE sunwriter.live_chapters SET deleted_at = now() WHERE id = ${id} RETURNING deleted_at`;
  return row?.deleted_at ?? null;
}

// --- Escenas ---------------------------------------------------------------------------

/** Escenas de un libro en el orden del manuscrito: por capítulo y luego por escena. */
export async function listSceneMeta(tx: Tx, projectId: string): Promise<SceneMetaRow[]> {
  return tx<SceneMetaRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.live_scenes s JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
    WHERE s.project_id = ${projectId}
    ORDER BY c.position, s.position`;
}

export async function listScenesWithContent(tx: Tx, projectId: string): Promise<SceneRow[]> {
  return tx<SceneRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           s.content, ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.live_scenes s JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
    WHERE s.project_id = ${projectId}
    ORDER BY c.position, s.position`;
}

export async function getScene(tx: Tx, id: string): Promise<SceneRow | null> {
  const [row] = await tx<SceneRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           s.content, ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.live_scenes s WHERE s.id = ${id}`;
  return row ?? null;
}

/** Escena vecina, viva o borrada (null si no existe o es ajena). */
export async function getSceneNeighbor(tx: Tx, id: string): Promise<NeighborRow | null> {
  const [row] = await tx<NeighborRow[]>`
    SELECT id, chapter_id AS parent_id, position, deleted_at IS NOT NULL AS deleted
    FROM sunwriter.scenes WHERE id = ${id}`;
  return row ?? null;
}

/** Como nextChapterId, para las escenas vivas de un capítulo. */
export async function nextSceneId(
  tx: Tx, chapterId: string, excludeId: string, afterPosition: string | null,
): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.live_scenes
    WHERE chapter_id = ${chapterId} AND id <> ${excludeId}
      AND (${afterPosition}::text IS NULL OR position > ${afterPosition}::text)
    ORDER BY position LIMIT 1`;
  return row?.id ?? null;
}

export async function lastScenePosition(tx: Tx, chapterId: string): Promise<string | null> {
  const [row] = await tx<{ position: string }[]>`
    SELECT position FROM sunwriter.live_scenes WHERE chapter_id = ${chapterId} ORDER BY position DESC LIMIT 1`;
  return row?.position ?? null;
}

export async function insertScene(
  tx: Tx, s: { projectId: string; chapterId: string; title: string; position: string },
): Promise<SceneMetaRow> {
  const [row] = await tx<SceneMetaRow[]>`
    INSERT INTO sunwriter.scenes (project_id, chapter_id, title, position)
    VALUES (${s.projectId}, ${s.chapterId}, ${s.title}, ${s.position})
    RETURNING id, project_id, chapter_id, title, synopsis, position, version, updated_at, 0 AS word_count`;
  return row;
}

/** Título y sinopsis. No cambia la versión: editarlos no debe chocar con el autoguardado del texto. */
export async function updateSceneMeta(
  tx: Tx, id: string, m: { title?: string; synopsis?: string },
): Promise<boolean> {
  const r = await tx`
    UPDATE sunwriter.live_scenes
    SET title = COALESCE(${m.title ?? null}::text, title), synopsis = COALESCE(${m.synopsis ?? null}::text, synopsis)
    WHERE id = ${id}`;
  return r.count === 1;
}

/**
 * Bloqueo optimista: solo guarda si nadie guardó desde baseVersion. Devuelve la versión nueva,
 * o null si la escena no existe o la versión no coincide (el servicio distingue los dos casos).
 */
export async function saveSceneContent(
  tx: Tx, id: string, baseVersion: number, content: DocNode, contentText: string,
): Promise<{ version: number; updated_at: Date } | null> {
  const [row] = await tx<{ version: number; updated_at: Date }[]>`
    UPDATE sunwriter.live_scenes
    SET content = ${json(tx, content)}, content_text = ${contentText}, version = version + 1
    WHERE id = ${id} AND version = ${baseVersion}
    RETURNING version, updated_at`;
  return row ?? null;
}

export async function currentSceneVersion(tx: Tx, id: string): Promise<number | null> {
  const [row] = await tx<{ version: number }[]>`SELECT version FROM sunwriter.live_scenes WHERE id = ${id}`;
  return row?.version ?? null;
}

export async function setScenePosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.live_scenes SET position = ${position} WHERE id = ${id}`;
}

/** Marca la escena como borrada. null si no existe, es ajena o ya estaba borrada. */
export async function markSceneDeleted(tx: Tx, id: string): Promise<Date | null> {
  const [row] = await tx<{ deleted_at: Date }[]>`
    UPDATE sunwriter.live_scenes SET deleted_at = now() WHERE id = ${id} RETURNING deleted_at`;
  return row?.deleted_at ?? null;
}

/**
 * Marca las escenas vivas de un capítulo como borradas "con él" (mismo deleted_at: now() es el de la
 * transacción). Las que ya estaban borradas no se tocan. Devuelve los ids en orden de lectura.
 */
export async function markChapterScenesDeleted(tx: Tx, chapterId: string): Promise<string[]> {
  // Primero se bloquean por id, el mismo orden que al renombrar una ficha: si no, se interbloquean (ADR 0012).
  await tx`SELECT 1 FROM sunwriter.live_scenes WHERE chapter_id = ${chapterId} ORDER BY id FOR NO KEY UPDATE`;
  const rows = await tx<{ id: string; position: string }[]>`
    UPDATE sunwriter.live_scenes SET deleted_at = now(), deleted_with_chapter = true
    WHERE chapter_id = ${chapterId} RETURNING id, position`;
  return rows.toSorted((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0)).map((r) => r.id);
}

/**
 * Al volver a «con escenas»: la escena sin título que es la única viva de un capítulo con título propio toma ese
 * título (ADR 0023). No cambia su fecha, contenido ni versión. Llamar ANTES de bloquear el libro: bloquea las
 * escenas por id, el mismo orden (escena y luego libro) que el autoguardado.
 */
export async function lockUntitledScenes(tx: Tx, projectId: string): Promise<void> {
  await tx`
    SELECT 1 FROM sunwriter.live_scenes WHERE project_id = ${projectId} AND title = '' ORDER BY id FOR NO KEY UPDATE`;
}

export async function titleLoneScenes(tx: Tx, projectId: string): Promise<void> {
  // Local a la transacción: el disparador scenes_touch no cambia updated_at mientras esté activo (migración 0013).
  await tx`SELECT set_config('app.keep_scene_dates', 'on', true)`;
  await tx`
    UPDATE sunwriter.live_scenes s SET title = c.title
    FROM sunwriter.live_chapters c
    WHERE c.id = s.chapter_id AND s.project_id = ${projectId} AND s.title = '' AND c.title <> ''
      AND NOT EXISTS (SELECT 1 FROM sunwriter.live_scenes o WHERE o.chapter_id = s.chapter_id AND o.id <> s.id)`;
  await tx`SELECT set_config('app.keep_scene_dates', 'off', true)`;
}

// --- Historial de versiones -------------------------------------------------------------

/**
 * Copia automática "como máximo cada N segundos": inserta solo si no hay ninguna versión más reciente.
 * Todo en SQL con el reloj de la BD (no se mezcla con el de Node). Devuelve si creó la copia.
 */
export async function insertAutoVersionIfDue(
  tx: Tx, sceneId: string, content: DocNode, intervalSeconds: number,
): Promise<boolean> {
  const r = await tx`
    INSERT INTO sunwriter.scene_versions (scene_id, content, kind)
    SELECT ${sceneId}, ${json(tx, content)}::jsonb, 'auto'
    WHERE NOT EXISTS (
      SELECT 1 FROM sunwriter.scene_versions
      WHERE scene_id = ${sceneId} AND created_at > now() - make_interval(secs => ${intervalSeconds})
    )`;
  return r.count === 1;
}

export async function insertVersion(
  tx: Tx, sceneId: string, content: DocNode, kind: "auto" | "manual",
): Promise<VersionMetaRow> {
  const [row] = await tx<VersionMetaRow[]>`
    INSERT INTO sunwriter.scene_versions (scene_id, content, kind) VALUES (${sceneId}, ${json(tx, content)}, ${kind})
    RETURNING id, scene_id, kind, created_at`;
  return row;
}

export async function listVersions(tx: Tx, sceneId: string): Promise<VersionMetaRow[]> {
  return tx<VersionMetaRow[]>`
    SELECT v.id, v.scene_id, v.kind, v.created_at
    FROM sunwriter.scene_versions v JOIN sunwriter.live_scenes s ON s.id = v.scene_id
    WHERE v.scene_id = ${sceneId} ORDER BY v.created_at DESC`;
}

export async function getVersion(tx: Tx, sceneId: string, versionId: string): Promise<VersionRow | null> {
  const [row] = await tx<VersionRow[]>`
    SELECT v.id, v.scene_id, v.kind, v.created_at, v.content
    FROM sunwriter.scene_versions v JOIN sunwriter.live_scenes s ON s.id = v.scene_id
    WHERE v.id = ${versionId} AND v.scene_id = ${sceneId}`;
  return row ?? null;
}

// --- Papelera: restaurar, listar y limpiar ------------------------------------------------
// Estas funciones usan las tablas (no las vistas). El plazo se pasa en segundos y se compara con el reloj de la BD.

const WITHIN_WINDOW = (tx: Tx, seconds: number, column = "deleted_at") =>
  tx`${tx(column)} IS NOT NULL AND ${tx(column)} > now() - make_interval(secs => ${seconds})`;

/** Capítulo borrado que sigue dentro del plazo (null si no existe, es ajeno, está vivo o ya venció). */
export async function getDeletedChapter(tx: Tx, id: string, windowSeconds: number): Promise<DeletedChapterRow | null> {
  const [row] = await tx<DeletedChapterRow[]>`
    SELECT ${tx.unsafe(CHAPTER_COLUMNS)}, deleted_at FROM sunwriter.chapters
    WHERE id = ${id} AND ${WITHIN_WINDOW(tx, windowSeconds)}`;
  return row ?? null;
}

export async function getDeletedScene(tx: Tx, id: string, windowSeconds: number): Promise<DeletedSceneRow | null> {
  const [row] = await tx<DeletedSceneRow[]>`
    SELECT id, project_id, chapter_id, position, deleted_at, deleted_with_chapter FROM sunwriter.scenes
    WHERE id = ${id} AND ${WITHIN_WINDOW(tx, windowSeconds)}`;
  return row ?? null;
}

/** Cómo está ocupado el sitio de una posición entre los hermanos vivos (ver restore* del servicio). */
export type Slot = { occupied: boolean; prev: string | null; next: string | null };

async function slotAround(
  tx: Tx, view: "live_chapters" | "live_scenes", parentColumn: "project_id" | "chapter_id",
  parentId: string, position: string,
): Promise<Slot> {
  const table = tx(`sunwriter.${view}`);
  const parent = tx(parentColumn);
  const [{ occupied, prev }] = await tx<{ occupied: boolean; prev: string | null }[]>`
    SELECT EXISTS (SELECT 1 FROM ${table} WHERE ${parent} = ${parentId} AND position = ${position}::text) AS occupied,
           (SELECT max(position) FROM ${table} WHERE ${parent} = ${parentId} AND position < ${position}::text) AS prev`;
  const [{ next }] = await tx<{ next: string | null }[]>`
    SELECT min(position) AS next FROM ${table}
    WHERE ${parent} = ${parentId} AND (${prev}::text IS NULL OR position > ${prev}::text)`;
  return { occupied, prev, next };
}

export const chapterSlot = (tx: Tx, projectId: string, position: string) =>
  slotAround(tx, "live_chapters", "project_id", projectId, position);
export const sceneSlot = (tx: Tx, chapterId: string, position: string) =>
  slotAround(tx, "live_scenes", "chapter_id", chapterId, position);

/** Devuelve el capítulo a la vida con la posición indicada. false si dejó de estar borrado o venció. */
export async function restoreChapterRow(tx: Tx, id: string, position: string, windowSeconds: number): Promise<boolean> {
  const r = await tx`
    UPDATE sunwriter.chapters SET deleted_at = NULL, position = ${position}
    WHERE id = ${id} AND ${WITHIN_WINDOW(tx, windowSeconds)}`;
  return r.count === 1;
}

/** Restaura las escenas que se borraron con el capítulo (no las que ya estaban borradas antes). */
export async function restoreChapterScenes(
  tx: Tx, chapterId: string,
): Promise<{ id: string; project_id: string; position: string; content: DocNode }[]> {
  // Por id antes de actualizar, como al borrar el capítulo.
  await tx`
    SELECT 1 FROM sunwriter.scenes WHERE chapter_id = ${chapterId} AND deleted_with_chapter
    ORDER BY id FOR NO KEY UPDATE`;
  const rows = await tx<{ id: string; project_id: string; position: string; content: DocNode }[]>`
    UPDATE sunwriter.scenes SET deleted_at = NULL, deleted_with_chapter = false
    WHERE chapter_id = ${chapterId} AND deleted_with_chapter
    RETURNING id, project_id, position, content`;
  return rows.toSorted((a, b) => (a.position < b.position ? -1 : a.position > b.position ? 1 : 0));
}

/** Devuelve la escena a la vida con la posición indicada. null si dejó de estar borrada o venció. */
export async function restoreSceneRow(
  tx: Tx, id: string, position: string, windowSeconds: number,
): Promise<{ content: DocNode } | null> {
  const [row] = await tx<{ content: DocNode }[]>`
    UPDATE sunwriter.scenes SET deleted_at = NULL, deleted_with_chapter = false, position = ${position}
    WHERE id = ${id} AND ${WITHIN_WINDOW(tx, windowSeconds)}
    RETURNING content`;
  return row ?? null;
}

export type TrashChapterRow = { id: string; title: string; deleted_at: Date };
export type TrashSceneRow = {
  id: string; title: string; deleted_at: Date; deleted_with_chapter: boolean;
  chapter_id: string; chapter_title: string; chapter_deleted: boolean;
};

export async function listDeletedChapters(tx: Tx, projectId: string, windowSeconds: number): Promise<TrashChapterRow[]> {
  return tx<TrashChapterRow[]>`
    SELECT id, title, deleted_at FROM sunwriter.chapters
    WHERE project_id = ${projectId} AND ${WITHIN_WINDOW(tx, windowSeconds)}
    ORDER BY deleted_at DESC, position`;
}

/** Escenas borradas del libro (sueltas y con capítulo), con los datos de su capítulo. Orden de lectura dentro de un mismo borrado. */
export async function listDeletedScenes(tx: Tx, projectId: string, windowSeconds: number): Promise<TrashSceneRow[]> {
  return tx<TrashSceneRow[]>`
    SELECT s.id, s.title, s.deleted_at, s.deleted_with_chapter,
           c.id AS chapter_id, c.title AS chapter_title, (c.deleted_at IS NOT NULL) AS chapter_deleted
    FROM sunwriter.scenes s JOIN sunwriter.chapters c ON c.id = s.chapter_id
    WHERE s.project_id = ${projectId} AND ${WITHIN_WINDOW(tx, windowSeconds, "s.deleted_at")}
    ORDER BY s.deleted_at DESC, s.position`;
}

/** Borra de verdad lo vencido del usuario de la petición (RLS), con sus versiones y menciones. Devuelve cuántos capítulos y escenas. */
export async function purgeExpiredTrash(tx: Tx, retentionSeconds: number): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT sunwriter.purge_expired_trash(make_interval(secs => ${retentionSeconds})) AS n`;
  return n;
}
