// Lógica del cuadro de bienvenida y de «escribir sin escenas» (ADR 0023). El texto sigue guardado en escenas: cada
// escena de un capítulo es una «parte» suya, y nada de esto las mueve ni las cambia.
import { fill } from "../../i18n/format";

type ChapterScenes = { id: string; scenes: readonly { id: string }[] };

/** Lo que hace el botón del cuadro: en el primer capítulo si ya hay alguno; si no, crea los dos. */
export type WelcomeAction = { kind: "chapter" } | { kind: "scene"; chapterId: string };

/** null: el libro ya tiene dónde escribir y el cuadro no se enseña. */
export function welcomeAction(chapters: readonly ChapterScenes[]): WelcomeAction | null {
  if (chapters.some((c) => c.scenes.length > 0)) return null;
  return chapters.length > 0 ? { kind: "scene", chapterId: chapters[0].id } : { kind: "chapter" };
}

/**
 * El nombre de cada parte, por el id de su escena: el de su capítulo y, si tiene varias, cuál es («Capítulo 3,
 * parte 2»). `template` lleva {chapter} y {n}.
 */
export function partNames(
  chapters: readonly ChapterScenes[], chapterNames: ReadonlyMap<string, string>, template: string,
): Map<string, string> {
  return new Map(chapters.flatMap((c) => {
    const chapter = chapterNames.get(c.id) ?? "";
    return c.scenes.map((s, i): [string, string] =>
      [s.id, c.scenes.length === 1 ? chapter : fill(template, { chapter, n: i + 1 })]);
  }));
}

/**
 * A qué parte lleva un capítulo: a la abierta si es suya (no se mueve el cursor) y si no a la primera. null: el
 * capítulo todavía no tiene ninguna y hay que crearla.
 */
export function chapterTarget(chapter: ChapterScenes, openId: string | null): string | null {
  return chapter.scenes.find((s) => s.id === openId)?.id ?? chapter.scenes[0]?.id ?? null;
}

/** Abrir la escena que ya hay, o lo que falte por crear. */
export type WritingStep = WelcomeAction | { kind: "open"; sceneId: string };

/**
 * Lo que hace el botón del cuadro cuando le llega el turno. Se decide con la estructura de ese momento y no con la de
 * la pulsación: lo que iba delante en la fila pudo crear una parte o todo.
 */
export function startStep(chapters: readonly ChapterScenes[]): WritingStep {
  return welcomeAction(chapters) ?? { kind: "open", sceneId: chapters.find((c) => c.scenes.length > 0)!.scenes[0].id };
}

/** Lo mismo al entrar a escribir en un capítulo. null: el capítulo ya no está. */
export function chapterStep(chapters: readonly ChapterScenes[], chapterId: string): WritingStep | null {
  const chapter = chapters.find((c) => c.id === chapterId);
  if (!chapter) return null;
  const [first] = chapter.scenes;
  return first ? { kind: "open", sceneId: first.id } : { kind: "scene", chapterId };
}
