// Acceso a datos del manuscrito (SQL directo). Todas las funciones reciben la transacción de
// withUser(): RLS ya filtra por dueño, así que aquí no aparece owner_id en ningún WHERE, y una fila
// ajena simplemente "no existe" (se responde 404, sin revelar que existe).
import type { TransactionSql } from "postgres";
import type { DocNode } from "./content";

type Tx = TransactionSql;

export type ProjectRow = { id: string; title: string; series_id: string | null; created_at: Date; updated_at: Date };
export type ChapterRow = { id: string; project_id: string; title: string; position: string };
export type SceneMetaRow = {
  id: string; project_id: string; chapter_id: string; title: string; synopsis: string;
  position: string; version: number; word_count: number; updated_at: Date;
};
export type SceneRow = SceneMetaRow & { content: DocNode };
export type VersionMetaRow = { id: string; scene_id: string; kind: "auto" | "manual"; created_at: Date };
export type VersionRow = VersionMetaRow & { content: DocNode };

// Palabras del texto plano derivado; en SQL para no traer el contenido completo solo para contar.
const WORD_COUNT = `CASE WHEN btrim(s.content_text) = '' THEN 0
  ELSE cardinality(regexp_split_to_array(btrim(s.content_text), '\\s+')) END`;

// JSONB: se envía con tx.json(). Ojo: JSON.stringify(doc) + ::jsonb en postgres.js v4 guarda un
// *string* JSON (no el objeto); lo detectaron las pruebas de integración.
const json = (tx: Tx, doc: DocNode) => tx.json(doc as unknown as Parameters<Tx["json"]>[0]);

// --- Libros ----------------------------------------------------------------------------

export async function listProjects(tx: Tx): Promise<ProjectRow[]> {
  return tx<ProjectRow[]>`
    SELECT id, title, series_id, created_at, updated_at FROM sunwriter.projects ORDER BY updated_at DESC`;
}

export async function getProject(tx: Tx, id: string): Promise<ProjectRow | null> {
  const [row] = await tx<ProjectRow[]>`
    SELECT id, title, series_id, created_at, updated_at FROM sunwriter.projects WHERE id = ${id}`;
  return row ?? null;
}

export async function insertProject(tx: Tx, title: string): Promise<ProjectRow> {
  const [row] = await tx<ProjectRow[]>`
    INSERT INTO sunwriter.projects (title) VALUES (${title})
    RETURNING id, title, series_id, created_at, updated_at`;
  return row;
}

export async function updateProject(tx: Tx, id: string, title: string): Promise<ProjectRow | null> {
  const [row] = await tx<ProjectRow[]>`
    UPDATE sunwriter.projects SET title = ${title} WHERE id = ${id}
    RETURNING id, title, series_id, created_at, updated_at`;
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
    SELECT id, project_id, title, position FROM sunwriter.chapters
    WHERE project_id = ${projectId} ORDER BY position`;
}

export async function getChapter(tx: Tx, id: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    SELECT id, project_id, title, position FROM sunwriter.chapters WHERE id = ${id}`;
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
    SELECT id, project_id, title, position FROM sunwriter.chapters WHERE id = ${id} FOR NO KEY UPDATE`;
  return row ?? null;
}

/**
 * Id del primer capítulo del libro después de afterPosition (o el primero de todos si es null), sin contar
 * excludeId. null si no hay ninguno.
 */
export async function nextChapterId(
  tx: Tx, projectId: string, excludeId: string, afterPosition: string | null,
): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.chapters
    WHERE project_id = ${projectId} AND id <> ${excludeId}
      AND (${afterPosition}::text IS NULL OR position > ${afterPosition}::text)
    ORDER BY position LIMIT 1`;
  return row?.id ?? null;
}

export async function lastChapterPosition(tx: Tx, projectId: string): Promise<string | null> {
  const [row] = await tx<{ position: string }[]>`
    SELECT position FROM sunwriter.chapters WHERE project_id = ${projectId} ORDER BY position DESC LIMIT 1`;
  return row?.position ?? null;
}

export async function insertChapter(tx: Tx, c: { projectId: string; title: string; position: string }): Promise<ChapterRow> {
  const [row] = await tx<ChapterRow[]>`
    INSERT INTO sunwriter.chapters (project_id, title, position) VALUES (${c.projectId}, ${c.title}, ${c.position})
    RETURNING id, project_id, title, position`;
  return row;
}

export async function updateChapter(tx: Tx, id: string, title: string): Promise<ChapterRow | null> {
  const [row] = await tx<ChapterRow[]>`
    UPDATE sunwriter.chapters SET title = ${title} WHERE id = ${id} RETURNING id, project_id, title, position`;
  return row ?? null;
}

export async function setChapterPosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.chapters SET position = ${position} WHERE id = ${id}`;
}

export async function deleteChapter(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.chapters WHERE id = ${id}`).count === 1;
}

// --- Escenas ---------------------------------------------------------------------------

/** Escenas de un libro en el orden del manuscrito: por capítulo y luego por escena. */
export async function listSceneMeta(tx: Tx, projectId: string): Promise<SceneMetaRow[]> {
  return tx<SceneMetaRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.scenes s JOIN sunwriter.chapters c ON c.id = s.chapter_id
    WHERE s.project_id = ${projectId}
    ORDER BY c.position, s.position`;
}

export async function listScenesWithContent(tx: Tx, projectId: string): Promise<SceneRow[]> {
  return tx<SceneRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           s.content, ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.scenes s JOIN sunwriter.chapters c ON c.id = s.chapter_id
    WHERE s.project_id = ${projectId}
    ORDER BY c.position, s.position`;
}

export async function getScene(tx: Tx, id: string): Promise<SceneRow | null> {
  const [row] = await tx<SceneRow[]>`
    SELECT s.id, s.project_id, s.chapter_id, s.title, s.synopsis, s.position, s.version, s.updated_at,
           s.content, ${tx.unsafe(WORD_COUNT)} AS word_count
    FROM sunwriter.scenes s WHERE s.id = ${id}`;
  return row ?? null;
}

/** Como nextChapterId, para las escenas de un capítulo. */
export async function nextSceneId(
  tx: Tx, chapterId: string, excludeId: string, afterPosition: string | null,
): Promise<string | null> {
  const [row] = await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.scenes
    WHERE chapter_id = ${chapterId} AND id <> ${excludeId}
      AND (${afterPosition}::text IS NULL OR position > ${afterPosition}::text)
    ORDER BY position LIMIT 1`;
  return row?.id ?? null;
}

export async function lastScenePosition(tx: Tx, chapterId: string): Promise<string | null> {
  const [row] = await tx<{ position: string }[]>`
    SELECT position FROM sunwriter.scenes WHERE chapter_id = ${chapterId} ORDER BY position DESC LIMIT 1`;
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
    UPDATE sunwriter.scenes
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
    UPDATE sunwriter.scenes
    SET content = ${json(tx, content)}, content_text = ${contentText}, version = version + 1
    WHERE id = ${id} AND version = ${baseVersion}
    RETURNING version, updated_at`;
  return row ?? null;
}

export async function currentSceneVersion(tx: Tx, id: string): Promise<number | null> {
  const [row] = await tx<{ version: number }[]>`SELECT version FROM sunwriter.scenes WHERE id = ${id}`;
  return row?.version ?? null;
}

export async function setScenePosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.scenes SET position = ${position} WHERE id = ${id}`;
}

export async function deleteScene(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.scenes WHERE id = ${id}`).count === 1;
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
    SELECT id, scene_id, kind, created_at FROM sunwriter.scene_versions
    WHERE scene_id = ${sceneId} ORDER BY created_at DESC`;
}

export async function getVersion(tx: Tx, sceneId: string, versionId: string): Promise<VersionRow | null> {
  const [row] = await tx<VersionRow[]>`
    SELECT id, scene_id, kind, created_at, content FROM sunwriter.scene_versions
    WHERE id = ${versionId} AND scene_id = ${sceneId}`;
  return row ?? null;
}
