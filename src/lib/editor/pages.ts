// Estimado de páginas a partir de las palabras. No son páginas de verdad: la hoja no tiene tamaño fijo (ADR 0010).
import { fill } from "../../i18n/format";
import type { SceneMeta } from "@/lib/manuscript/client";

export const WORDS_PER_PAGE = 250;

/** Páginas aproximadas, hacia arriba: con una palabra ya hay una. */
export const estimatedPages = (words: number) => Math.ceil(words / WORDS_PER_PAGE);

/** Palabras de esas escenas. La abierta cuenta con lo que se está escribiendo. Se suman palabras, no páginas. */
export const totalWords = (scenes: readonly Pick<SceneMeta, "id" | "word_count">[], live: { sceneId: string; count: number } | null) =>
  scenes.reduce((sum, scene) => sum + (live?.sceneId === scene.id ? live.count : scene.word_count), 0);

export function pagesText(words: number, dict: { zero: string; one: string; other: string }): string {
  const pages = estimatedPages(words);
  return pages === 0 ? dict.zero : pages === 1 ? dict.one : fill(dict.other, { n: pages });
}
