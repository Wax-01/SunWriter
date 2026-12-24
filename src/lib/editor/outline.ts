// Lecturas de la estructura del libro: qué escena abrir y qué escena queda tras un borrado.
import type { Outline, SceneMeta } from "@/lib/manuscript/client";

/** Todas las escenas en orden de lectura. */
export const flatScenes = (outline: Outline): SceneMeta[] => outline.chapters.flatMap((c) => c.scenes);

/** La escena editada más recientemente (la que se abre sin `?scene=`). null si el libro no tiene escenas. */
export function initialSceneId(outline: Outline): string | null {
  let best: SceneMeta | null = null;
  for (const scene of flatScenes(outline)) {
    if (!best || Date.parse(scene.updated_at) > Date.parse(best.updated_at)) best = scene;
  }
  return best?.id ?? null;
}

/**
 * Escena a abrir cuando se borran `deleted` y entre ellas está `openId`: la siguiente en orden de lectura que
 * sobreviva; si no hay, la anterior; si no queda ninguna, null.
 */
export function neighborAfterDelete(outline: Outline, deleted: readonly string[], openId: string): string | null {
  const ids = flatScenes(outline).map((s) => s.id);
  const at = ids.indexOf(openId);
  if (at === -1) return null;
  const gone = new Set(deleted);
  return ids.slice(at + 1).find((id) => !gone.has(id)) ?? ids.slice(0, at).findLast((id) => !gone.has(id)) ?? null;
}

/** La escena recién creada, al final de su capítulo. Si ya está, o no está su capítulo, no cambia nada. */
export function addScene(outline: Outline, scene: SceneMeta): Outline {
  if (flatScenes(outline).some((s) => s.id === scene.id)) return outline;
  return {
    ...outline,
    chapters: outline.chapters.map((c) => (c.id === scene.chapter_id ? { ...c, scenes: [...c.scenes, scene] } : c)),
  };
}

/** Cambia los datos de una escena sin tocar el resto. */
export function patchScene(outline: Outline, sceneId: string, patch: Partial<SceneMeta>): Outline {
  return {
    ...outline,
    chapters: outline.chapters.map((c) =>
      c.scenes.some((s) => s.id === sceneId)
        ? { ...c, scenes: c.scenes.map((s) => (s.id === sceneId ? { ...s, ...patch } : s)) }
        : c,
    ),
  };
}
