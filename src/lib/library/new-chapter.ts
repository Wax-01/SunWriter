// Capítulo nuevo con su primera escena, desde la biblioteca. La API los crea por separado, así que hay que saber decir en
// qué quedó cada paso: repetir a ciegas duplicaría.
import { outcomeUnknown } from "../api/client";
import type { ApiError } from "@/i18n/auth-errors";
import type { ManuscriptApi } from "../manuscript/client";

export type NewChapterResult =
  | { kind: "ready"; sceneId: string }
  /** El capítulo existe, la escena no: se puede reintentar solo la escena. */
  | { kind: "missing_scene"; chapterId: string; error: ApiError }
  | { kind: "not_created"; error: ApiError }
  /** No se sabe si algo se creó: hay que volver a leer la lista antes de repetir. */
  | { kind: "unknown"; error: ApiError };

/** La primera escena de un capítulo que ya existe. */
export async function createFirstScene(
  api: Pick<ManuscriptApi, "createScene">,
  chapterId: string,
): Promise<NewChapterResult> {
  const scene = await api.createScene(chapterId);
  if (scene.ok) return { kind: "ready", sceneId: scene.data.id };
  if (outcomeUnknown(scene.error)) return { kind: "unknown", error: scene.error };
  return { kind: "missing_scene", chapterId, error: scene.error };
}

export async function createChapterWithScene(
  api: Pick<ManuscriptApi, "createChapter" | "createScene">,
  projectId: string,
): Promise<NewChapterResult> {
  const chapter = await api.createChapter(projectId);
  if (!chapter.ok) {
    return { kind: outcomeUnknown(chapter.error) ? "unknown" : "not_created", error: chapter.error };
  }
  return createFirstScene(api, chapter.data.id);
}
