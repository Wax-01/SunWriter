// Capítulo nuevo con su primera escena, desde la biblioteca. La API los crea por separado, así que hay que saber decir en
// qué quedó cada paso: repetir a ciegas duplicaría.
import { outcomeUnknown } from "../api/client";
import type { ApiError } from "@/i18n/auth-errors";
import type { ChapterPatch, ManuscriptApi, ProjectPatch } from "../manuscript/client";
import type { ChapterNumbering } from "../editor/chapter-label";

export type NewChapterResult =
  | { kind: "ready"; sceneId: string }
  /** El capítulo existe, la escena no: se puede reintentar solo la escena. */
  | { kind: "missing_scene"; chapterId: string; error: ApiError }
  /** `bookSaved`: lo elegido para el libro sí se guardó, así que lo que se ve está viejo. */
  | { kind: "not_created"; error: ApiError; bookSaved?: true }
  /** No se sabe si algo se creó: hay que volver a leer la lista antes de repetir. */
  | { kind: "unknown"; error: ApiError };

/** Lo elegido en la ventana de capítulo nuevo. */
export type ChapterSetup = {
  /** Solo cuando se preguntó cómo nombrar los capítulos (el primero del libro). */
  numbering?: ChapterNumbering;
  /** Sin definir si la ventana no mostró el campo del título. */
  title?: string;
  description: string;
  dontAskAgain: boolean;
};

/** Lo que hay que guardar en el libro antes de crear el capítulo, o null si nada. */
export function setupPatch({ numbering, dontAskAgain }: ChapterSetup): ProjectPatch | null {
  if (!numbering && !dontAskAgain) return null;
  return {
    ...(numbering ? { chapterNumbering: numbering } : {}),
    ...(dontAskAgain ? { askChapterDescription: false } : {}),
  };
}

/**
 * De lo escrito en la ventana, lo que hay que poner en un capítulo que ya se había creado: solo lo que no tenga. null si
 * nada.
 */
export function missingChapterText(chapter: { title: string; description: string }, setup?: ChapterSetup): ChapterPatch | null {
  const patch: ChapterPatch = {};
  if (setup?.title && !chapter.title) patch.title = setup.title;
  if (setup?.description && !chapter.description) patch.description = setup.description;
  return Object.keys(patch).length > 0 ? patch : null;
}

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
  api: Pick<ManuscriptApi, "createChapter" | "createScene" | "updateProject">,
  projectId: string,
  setup?: ChapterSetup,
  /** Otro cambio del libro que se guarda con lo elegido: el modo sin escenas, desde el cuadro de bienvenida. */
  extra?: ProjectPatch,
): Promise<NewChapterResult> {
  const failed = (error: ApiError): NewChapterResult => ({ kind: outcomeUnknown(error) ? "unknown" : "not_created", error });
  const chosen = setup ? setupPatch(setup) : null;
  const patch = chosen || extra ? { ...chosen, ...extra } : null;
  if (patch) {
    const saved = await api.updateProject(projectId, patch);
    if (!saved.ok) return failed(saved.error);
  }
  const chapter = await api.createChapter(projectId, setup?.description, setup?.title);
  if (!chapter.ok) {
    const result = failed(chapter.error);
    return patch && result.kind === "not_created" ? { ...result, bookSaved: true } : result;
  }
  return createFirstScene(api, chapter.data.id);
}
