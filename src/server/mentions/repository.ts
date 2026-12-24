// Acceso a datos de las menciones: qué fichas menciona cada escena (scene_entities) y dónde aparece
// cada ficha. Todo recibe la transacción de withUser(): RLS filtra por dueño, así que no hay owner_id
// en los WHERE y lo ajeno "no existe".
import type { TransactionSql } from "postgres";
import { docToText, extractMentionIds, mentionNames, type DocNode } from "../manuscript/content";

type Tx = TransactionSql;

export type MentionSync = {
  /** Fichas válidas que quedaron en scene_entities. */
  valid: string[];
  /** Ids de tipo string que se ignoraron (no UUID, inexistentes, ajenos o fuera de alcance), en orden de aparición. */
  ignored: string[];
};

/**
 * Deja scene_entities con exactamente las fichas válidas de candidateIds. Válida = existe, es del
 * usuario y es del libro de la escena o de su saga actual (la misma regla que el trigger
 * scene_entities_scope, que queda como red de seguridad). FOR KEY SHARE: la ficha no se puede borrar
 * entre el filtro y el INSERT.
 */
export async function syncSceneMentions(
  tx: Tx, sceneId: string, projectId: string, candidateIds: string[],
): Promise<string[]> {
  const valid = candidateIds.length === 0 ? [] : (await tx<{ id: string }[]>`
    SELECT e.id FROM sunwriter.entities e
    WHERE e.id = ANY(${candidateIds}::uuid[])
      AND (e.project_id = ${projectId}
           OR e.series_id = (SELECT series_id FROM sunwriter.projects WHERE id = ${projectId}))
    FOR KEY SHARE OF e`).map((r) => r.id);
  await tx`
    DELETE FROM sunwriter.scene_entities
    WHERE scene_id = ${sceneId} AND NOT (entity_id = ANY(${valid}::uuid[]))`;
  if (valid.length > 0) {
    await tx`
      INSERT INTO sunwriter.scene_entities (scene_id, entity_id)
      SELECT ${sceneId}, v FROM unnest(${valid}::uuid[]) AS v
      ON CONFLICT DO NOTHING`;
  }
  return valid;
}

/** Extrae las menciones del documento, sincroniza la escena y calcula lo ignorado. */
export async function syncSceneFromDoc(
  tx: Tx, sceneId: string, projectId: string, doc: DocNode,
): Promise<MentionSync> {
  const { ids, ignored } = extractMentionIds(doc);
  const valid = await syncSceneMentions(tx, sceneId, projectId, ids);
  const kept = new Set(valid);
  // Orden de aparición: ids y no-UUID por separado; se mezclan según su posición en el documento.
  const rejected = new Set([...ids.filter((id) => !kept.has(id)), ...ignored]);
  return { valid, ignored: orderByAppearance(doc, rejected) };
}

/** Los ids rechazados, sin repetir y en el orden en que aparecen en el documento. */
function orderByAppearance(doc: DocNode, rejected: Set<string>): string[] {
  const out: string[] = [];
  if (rejected.size === 0) return out;
  const lowered = new Map([...rejected].map((id) => [id.toLowerCase(), id]));
  const seen = new Set<string>();
  const stack: DocNode[] = [doc];
  while (stack.length) {
    const node = stack.pop()!;
    const id = node.type === "mention" ? node.attrs?.id : undefined;
    if (typeof id === "string") {
      // Los UUID rechazados están en minúsculas; los que no son UUID, tal cual.
      const key = rejected.has(id) ? id : lowered.get(id.toLowerCase());
      if (key !== undefined && !seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
    if (node.content?.length) for (let i = node.content.length - 1; i >= 0; i--) stack.push(node.content[i]);
  }
  return out;
}

/**
 * Re-sincroniza todas las escenas de un libro desde su contenido (al meterlo o sacarlo de una saga).
 * Lee el contenido de cada escena: es poco frecuente y se documenta como límite en el ADR 0006.
 * Las escenas se leen con FOR KEY SHARE: la limpieza de la papelera o borrar el libro entretanto espera a que
 * termine (si no, el INSERT fallaría con 23514/23503 → 500). Borrar una escena o un capítulo ahora es un UPDATE de
 * deleted_at (no de clave): no espera, y al restaurar se vuelve a sincronizar. Es compatible con el FOR NO KEY UPDATE del autoguardado.
 */
export async function resyncProjectMentions(tx: Tx, projectId: string): Promise<void> {
  const scenes = await tx<{ id: string; content: DocNode }[]>`
    SELECT id, content FROM sunwriter.scenes WHERE project_id = ${projectId} ORDER BY id FOR KEY SHARE`;
  for (const scene of scenes) {
    await syncSceneMentions(tx, scene.id, projectId, extractMentionIds(scene.content).ids);
  }
}

// --- Nombres actuales en content_text ---------------------------------------------------------
// Orden de bloqueo único: ficha y luego escena, tanto al guardar como al renombrar. Así ninguno de los dos
// escribe un nombre viejo ni se interbloquean (ADR 0012).

/**
 * Nombres actuales de las fichas, bloqueadas con FOR SHARE: no se pueden renombrar hasta que termine el
 * guardado. Hay que llamarla ANTES de actualizar la escena.
 */
export async function lockEntityNames(tx: Tx, ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const rows = await tx<{ id: string; name: string }[]>`
    SELECT id, name FROM sunwriter.entities WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR SHARE`;
  return new Map(rows.map((r) => [r.id, r.name]));
}

const REWRITE_BATCH = 100;

/**
 * Tras renombrar una ficha (su fila ya está bloqueada por el UPDATE), reescribe content_text en las escenas
 * que la mencionan, también las de la papelera. No toca version ni el documento, y solo escribe las que cambian.
 */
export async function rewriteSceneTexts(tx: Tx, entityId: string): Promise<void> {
  const ids = (await tx<{ scene_id: string }[]>`
    SELECT scene_id FROM sunwriter.scene_entities WHERE entity_id = ${entityId} ORDER BY scene_id`).map((r) => r.scene_id);
  for (let from = 0; from < ids.length; from += REWRITE_BATCH) {
    const scenes = await tx<{ id: string; content: DocNode; content_text: string }[]>`
      SELECT id, content, content_text FROM sunwriter.scenes
      WHERE id = ANY(${ids.slice(from, from + REWRITE_BATCH)}::uuid[]) ORDER BY id FOR NO KEY UPDATE`;
    // Los demás nombres se leen DESPUÉS de bloquear las escenas: si otro renombrado terminó, ya se ve. Sin
    // bloquearlos (sería escena y luego ficha, el orden inverso).
    const mentioned = [...new Set(scenes.flatMap((s) => extractMentionIds(s.content).ids))];
    const names = new Map((await tx<{ id: string; name: string }[]>`
      SELECT id, name FROM sunwriter.entities WHERE id = ANY(${mentioned}::uuid[])`).map((r) => [r.id, r.name]));
    const resolve = mentionNames(names);
    const changed = scenes
      .map((s) => ({ id: s.id, before: s.content_text, text: docToText(s.content, resolve) }))
      .filter((s) => s.text !== s.before);
    if (changed.length === 0) continue;
    await tx`
      UPDATE sunwriter.scenes s SET content_text = v.text
      FROM unnest(${changed.map((c) => c.id)}::uuid[], ${changed.map((c) => c.text)}::text[]) AS v(id, text)
      WHERE s.id = v.id`;
  }
}

// --- "¿En qué escenas aparece esta ficha?" ----------------------------------------------------

export type AppearanceRow = {
  book_id: string; book_title: string; scene_id: string; scene_title: string; synopsis: string;
  chapter_id: string; chapter_title: string;
  /** La escena la menciona (scene_entities). */
  mentioned: boolean;
  /** Texto normalizado, solo si contiene el nombre: el servicio decide si además está escrito a mano. */
  search_text: string | null;
};

/**
 * Escenas vivas (no borradas) que mencionan la ficha o cuyo texto contiene su nombre (`namePattern`, patrón
 * LIKE ya normalizado y escapado; null si no hay nada que buscar), en orden de lectura dentro de cada libro y
 * los libros en el orden de la saga (P2: por defensa, solo libros que siguen siendo del libro/saga de la ficha).
 */
export async function listEntityAppearances(
  tx: Tx, entity: { id: string; project_id: string | null; series_id: string | null }, namePattern: string | null,
): Promise<AppearanceRow[]> {
  return tx<AppearanceRow[]>`
    SELECT p.id AS book_id, p.title AS book_title, s.id AS scene_id, s.title AS scene_title, s.synopsis,
           c.id AS chapter_id, c.title AS chapter_title, (se.scene_id IS NOT NULL) AS mentioned,
           CASE WHEN s.search_text LIKE ${namePattern}::text THEN s.search_text END AS search_text
    FROM sunwriter.projects p
    JOIN sunwriter.live_scenes s ON s.project_id = p.id
    JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
    LEFT JOIN sunwriter.scene_entities se ON se.scene_id = s.id AND se.entity_id = ${entity.id}
    WHERE (p.id = ${entity.project_id} OR p.series_id = ${entity.series_id})
      AND (se.scene_id IS NOT NULL OR s.search_text LIKE ${namePattern}::text)
    ORDER BY p.series_position NULLS FIRST, p.id, c.position, s.position`;
}

/** Documentos de esas escenas, para separar lo escrito a mano de lo que aportan las menciones. */
export async function listSceneContents(tx: Tx, ids: string[]): Promise<{ id: string; content: DocNode }[]> {
  return tx<{ id: string; content: DocNode }[]>`
    SELECT id, content FROM sunwriter.live_scenes WHERE id = ANY(${ids}::uuid[])`;
}
