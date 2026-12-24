// Lo que se hace con los resultados antes de pintarlos.
import type { Fragment, SearchBook, SearchScene } from "./client";

export type Part = { text: string; match: boolean };

/** El fragmento en tramos, con y sin coincidencia. `matches` viene en orden y sin solaparse. */
export function splitFragment({ text, matches }: Fragment): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const { start, end } of matches) {
    if (start > at) parts.push({ text: text.slice(at, start), match: false });
    parts.push({ text: text.slice(start, end), match: true });
    at = end;
  }
  if (at < text.length) parts.push({ text: text.slice(at), match: false });
  return parts;
}

/** Las escenas cargadas, en orden. */
export const sceneIds = (books: readonly SearchBook[]) =>
  books.flatMap((book) => book.chapters.flatMap((chapter) => chapter.scenes.map((scene) => scene.id)));

/** Junta lo de `next` en `list` por id: lo nuevo, al final; lo que ya estaba, con `merge`. */
function mergeById<T extends { id: string }>(list: readonly T[], next: readonly T[], merge: (known: T, more: T) => T): T[] {
  const result = [...list];
  for (const item of next) {
    const at = result.findIndex((known) => known.id === item.id);
    if (at === -1) result.push(item);
    else result[at] = merge(result[at], item);
  }
  return result;
}

/** Una página más. Un libro o un capítulo partido entre dos páginas queda junto, y ninguna escena se repite. */
export function mergePages(books: readonly SearchBook[], next: readonly SearchBook[]): SearchBook[] {
  return mergeById(books, next, (book, more) => ({
    ...book,
    chapters: mergeById(book.chapters, more.chapters, (chapter, rest) => ({
      ...chapter,
      scenes: mergeById<SearchScene>(chapter.scenes, rest.scenes, (known) => known),
    })),
  }));
}
