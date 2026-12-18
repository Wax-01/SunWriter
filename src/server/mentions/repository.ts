// Acceso a datos de las menciones: qué fichas menciona cada escena (scene_entities) y dónde aparece
// cada ficha. Todo recibe la transacción de withUser(): RLS filtra por dueño, así que no hay owner_id
// en los WHERE y lo ajeno "no existe".
import type { TransactionSql } from "postgres";
import { extractMentionIds, type DocNode } from "../manuscript/content";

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

// --- "¿En qué escenas aparece esta ficha?" ----------------------------------------------------

export type AppearanceRow = {
  book_id: string; book_title: string; scene_id: string; scene_title: string; synopsis: string;
  chapter_id: string; chapter_title: string;
};

/**
 * Escenas vivas (no borradas) que mencionan la ficha, en orden de lectura dentro de cada libro y los libros en el orden de
 * la saga (P2: por defensa, solo libros que siguen siendo del libro/saga de la ficha).
 */
export async function listEntityAppearances(
  tx: Tx, entity: { id: string; project_id: string | null; series_id: string | null },
): Promise<AppearanceRow[]> {
  return tx<AppearanceRow[]>`
    SELECT p.id AS book_id, p.title AS book_title, s.id AS scene_id, s.title AS scene_title, s.synopsis,
           c.id AS chapter_id, c.title AS chapter_title
    FROM sunwriter.scene_entities se
    JOIN sunwriter.live_scenes s ON s.id = se.scene_id
    JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
    JOIN sunwriter.projects p ON p.id = s.project_id
    WHERE se.entity_id = ${entity.id}
      AND (p.id = ${entity.project_id} OR p.series_id = ${entity.series_id})
    ORDER BY p.series_position NULLS FIRST, p.id, c.position, s.position`;
}
