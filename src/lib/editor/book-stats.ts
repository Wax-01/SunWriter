// Las cifras del contador y de «Información del libro»: salen de aquí para que no den números distintos (ADR 0021).
import type { SceneMeta } from "@/lib/manuscript/client";
import { countWords, docToText, type DocNode } from "../../server/manuscript/content";
import type { Preferences } from "@/server/preferences/schemas";
import { estimatedPages, totalWords, type LiveCounts } from "./pages";

type Chapter = { id: string; title: string; scenes: readonly Pick<SceneMeta, "id" | "word_count">[] };

export type WordScope = Preferences["wordCountScope"];

/** Contar es recorrer el texto entero: se hace una vez por documento. */
const counted = new WeakMap<DocNode, number>();
function wordsOf(doc: DocNode): number {
  let words = counted.get(doc);
  if (words === undefined) counted.set(doc, (words = countWords(docToText(doc))));
  return words;
}

type PendingScene = { sceneId: string; getState(): { dirty: boolean }; content(): DocNode | null };

/**
 * Las escenas que no valen lo que dice el servidor: las que tienen texto sin guardar en esta pestaña y la abierta, que
 * cuenta con lo último que contó su hoja. Al guardarse, descartarse o borrarse, una escena deja de salir aquí.
 */
export function liveCounts(savers: readonly PendingScene[], open: { sceneId: string; count: number } | null): LiveCounts {
  const live = new Map<string, number>();
  for (const saver of savers) {
    if (saver.sceneId === open?.sceneId || !saver.getState().dirty) continue;
    const content = saver.content();
    if (content) live.set(saver.sceneId, wordsOf(content));
  }
  if (open) live.set(open.sceneId, open.count);
  return live;
}

type FetchedScene = { id: string; version: number; content: DocNode };

/**
 * El documento de cada escena de la estructura para la información del libro. Manda el autoguardado de esta pestaña si
 * sabe más que la respuesta del servidor (`newer`); una escena que la respuesta ya no trae (se borró en otro lugar)
 * solo cuenta si aquí tiene texto sin guardar.
 */
export function latestDocs(
  sceneIds: readonly string[],
  fetched: readonly FetchedScene[],
  newer: (sceneId: string, version: number) => Pick<PendingScene, "content"> | null,
): Map<string, DocNode> {
  const byId = new Map(fetched.map((scene) => [scene.id, scene]));
  const docs = new Map<string, DocNode>();
  for (const id of sceneIds) {
    const scene = byId.get(id);
    // Sin versión del servidor ninguna confirmada es posterior: solo vale lo que esté sin guardar.
    const doc = newer(id, scene?.version ?? Infinity)?.content() ?? scene?.content;
    if (doc) docs.set(id, doc);
  }
  return docs;
}

/** El capítulo de la escena abierta, si está en el libro. */
export const currentChapter = <T extends Chapter>(chapters: readonly T[], openId: string | null): T | undefined =>
  chapters.find((chapter) => chapter.scenes.some((scene) => scene.id === openId));

const bookWords = (chapters: readonly Chapter[], live: LiveCounts) => totalWords(chapters.flatMap((c) => c.scenes), live);

/** Lo que enseña el contador. Sin capítulo actual es el libro, y no se puede alternar. */
export function counterFigure(
  chapters: readonly Chapter[],
  live: LiveCounts,
  openId: string | null,
  preferred: WordScope,
): { scope: WordScope; words: number; canToggle: boolean } {
  const chapter = currentChapter(chapters, openId);
  if (chapter && preferred === "chapter") return { scope: "chapter", words: totalWords(chapter.scenes, live), canToggle: true };
  return { scope: "book", words: bookWords(chapters, live), canToggle: chapter !== undefined };
}

export type BookStats = {
  pages: number;
  chapters: number;
  scenes: number;
  words: number;
  /** Palabras entre todos los capítulos, también los vacíos, redondeado. */
  average: number;
  /** `number`: su lugar en el libro, desde 1. Null si el libro no tiene palabras. */
  longest: { number: number; title: string; words: number } | null;
};

export function bookStats(chapters: readonly Chapter[], live: LiveCounts): BookStats {
  const words = bookWords(chapters, live);
  let longest: BookStats["longest"] = null;
  chapters.forEach((chapter, index) => {
    const count = totalWords(chapter.scenes, live);
    // En un empate se queda el primero.
    if (count > (longest?.words ?? 0)) longest = { number: index + 1, title: chapter.title, words: count };
  });
  return {
    pages: estimatedPages(words),
    chapters: chapters.length,
    scenes: chapters.reduce((sum, chapter) => sum + chapter.scenes.length, 0),
    words,
    average: chapters.length ? Math.round(words / chapters.length) : 0,
    longest,
  };
}

/** Caracteres de los textos planos de las escenas. Los saltos de línea no cuentan en ninguna de las dos cifras. */
export function countCharacters(texts: readonly string[]): { withSpaces: number; withoutSpaces: number } {
  let withSpaces = 0;
  let withoutSpaces = 0;
  for (const text of texts) {
    // Por puntos de código y compuesto: una «é» es un carácter, venga como venga.
    for (const character of text.normalize("NFC")) {
      if (character === "\n" || character === "\r") continue;
      withSpaces++;
      if (!/\s/u.test(character)) withoutSpaces++;
    }
  }
  return { withSpaces, withoutSpaces };
}
