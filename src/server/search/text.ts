// Lógica de la búsqueda sin base de datos: consulta, patrón LIKE, posiciones, palabra entera y fragmentos.
// La regla de normalización es la de Postgres (sunwriter.normalize_text): aquí solo se aplica carácter a
// carácter con la tabla que devuelve la BD, para saber dónde cae cada coincidencia en el texto original.

export const FRAGMENTS_PER_SCENE = 3;
export const FRAGMENT_SIZE = 160;

/** Posición en el texto (índices de String.slice). */
export type Range = { start: number; end: number };
export type Fragment = { text: string; matches: Range[] };
/** Carácter no ASCII → cómo queda normalizado (puede ser vacío o más largo). */
export type CharTable = ReadonlyMap<string, string>;

/** Espacios seguidos (incluidos saltos de línea) como uno solo: así una frase nunca cruza párrafos. */
export const cleanQuery = (query: string) => query.replace(/\s+/gu, " ").trim();

/** %, _ y \ se buscan como texto normal. */
export const likeContains = (needle: string) => `%${needle.replace(/[\\%_]/g, "\\$&")}%`;

/** Caracteres no ASCII distintos: los únicos que hay que preguntarle a la BD. */
export function nonAsciiChars(texts: Iterable<string>): string[] {
  const chars = new Set<string>();
  for (const text of texts) for (const [ch] of text.matchAll(/[^\x00-\x7f]/gu)) chars.add(ch);
  return [...chars];
}

/** Texto normalizado y, por cada unidad suya, de dónde a dónde va en el original. */
export function normalizeWithMap(text: string, table: CharTable) {
  let normalized = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let offset = 0;
  for (const ch of text) {
    const out = table.get(ch) ?? ch.toLowerCase();
    const end = offset + ch.length;
    for (let i = 0; i < out.length; i++) {
      starts.push(offset);
      ends.push(end);
    }
    // Un carácter que desaparece (una tilde suelta) pertenece al anterior.
    if (out === "" && ends.length > 0) ends[ends.length - 1] = end;
    normalized += out;
    offset = end;
  }
  return { normalized, starts, ends };
}

/** Coincidencias de `needle` (ya normalizada) en el texto original, en orden y sin solaparse. */
export function findMatches(text: string, needle: string, table: CharTable): Range[] {
  const matches: Range[] = [];
  if (needle === "") return matches;
  const { normalized, starts, ends } = normalizeWithMap(text, table);
  for (let at = normalized.indexOf(needle); at !== -1; at = normalized.indexOf(needle, at + needle.length)) {
    const match = { start: starts[at], end: ends[at + needle.length - 1] };
    // Dos coincidencias dentro de un mismo carácter original ("s" en "ß") cuentan una vez.
    if (match.start >= (matches.at(-1)?.end ?? 0)) matches.push(match);
  }
  return matches;
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** ¿Aparece `needle` sin letras ni cifras pegadas? Los dos textos, ya normalizados. */
export function containsWholeWord(text: string, needle: string): boolean {
  if (needle === "") return false;
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    const before = Array.from(text.slice(Math.max(0, at - 2), at)).at(-1) ?? "";
    const code = text.codePointAt(at + needle.length);
    const after = code === undefined ? "" : String.fromCodePoint(code);
    if (!WORD_CHAR.test(before) && !WORD_CHAR.test(after)) return true;
  }
  return false;
}

const isSpace = (ch: string) => /\s/u.test(ch);
/** ¿El índice cae en medio de un par suplente (un emoji)? */
const splitsPair = (text: string, i: number) => {
  const code = text.charCodeAt(i);
  return code >= 0xdc00 && code <= 0xdfff;
};

/**
 * Hasta FRAGMENTS_PER_SCENE trozos de unos FRAGMENT_SIZE caracteres, sin salir del párrafo ni cortar
 * palabras. Las coincidencias que caben en el mismo trozo lo comparten; sus posiciones son relativas a él.
 */
export function buildFragments(text: string, matches: Range[]): Fragment[] {
  const fragments: Fragment[] = [];
  let i = 0;
  while (i < matches.length && fragments.length < FRAGMENTS_PER_SCENE) {
    const first = matches[i];
    const lineStart = text.lastIndexOf("\n", first.start) + 1;
    const newline = text.indexOf("\n", first.end);
    const lineEnd = newline === -1 ? text.length : newline;

    let start = Math.max(lineStart, first.start - Math.max(0, Math.floor((FRAGMENT_SIZE - (first.end - first.start)) / 2)));
    const end0 = Math.min(lineEnd, Math.max(start + FRAGMENT_SIZE, first.end));
    start = Math.max(lineStart, Math.min(start, end0 - FRAGMENT_SIZE));
    let end = end0;

    if (start > lineStart && !isSpace(text[start - 1])) {
      const space = text.slice(start, first.start).search(/\s/u);
      if (space !== -1) start += space + 1;
    }
    if (end < lineEnd && !isSpace(text[end])) {
      const space = text.slice(first.end, end).search(/\s\S*$/u);
      if (space !== -1) end = first.end + space;
    }
    if (splitsPair(text, start)) start -= 1;
    if (splitsPair(text, end)) end += 1;
    while (start < first.start && isSpace(text[start])) start++;
    while (end > first.end && isSpace(text[end - 1])) end--;

    const inside: Range[] = [];
    for (; i < matches.length && matches[i].end <= end; i++) {
      inside.push({ start: matches[i].start - start, end: matches[i].end - start });
    }
    fragments.push({ text: text.slice(start, end), matches: inside });
  }
  return fragments;
}
