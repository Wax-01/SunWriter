// Las palabras más repetidas de un capítulo (ADR 0021): sin mayúsculas ni puntuación, con tildes, y sin los nombres
// de los personajes ni las palabras vacías.
import type { Entity, Group } from "@/lib/entities/client";
import { STOP_WORDS } from "./stop-words";

export const TOP_WORDS = 5;

/** Letras y cifras, unidas por guion o apóstrofo («franco-alemán», «don't»). Una raya separa. */
const WORD = /[\p{L}\p{M}\p{Nd}\p{Nl}]+(?:['’‐‑-][\p{L}\p{M}\p{Nd}\p{Nl}]+)*/gu;

/** Las palabras del texto, en minúsculas y en orden. «Ana's» es «ana»; «let's» queda entero, para no ser el verbo «let». */
export const splitWords = (text: string): string[] =>
  Array.from(text.normalize("NFC").toLowerCase().matchAll(WORD), ([word]) => word.replaceAll("’", "'").replace(/(?<!^let)'s$/, ""));

/** Sin tildes ni diéresis, para comparar con los nombres. La ñ es otra letra: «Peña» no oculta «pena». */
const fold = (word: string) =>
  word.split("ñ").map((part) => part.normalize("NFD").replace(/\p{M}/gu, "")).join("ñ");

/**
 * Los nombres que no se cuentan. Es el único lugar que decide qué ficha es de un personaje: la de cualquier grupo salvo
 * el de «Lugares» por defecto (al renombrarlo deja de serlo).
 */
export const characterNames = (
  entities: readonly Pick<Entity, "group_id" | "name">[], groups: readonly Pick<Group, "id" | "builtin">[],
): string[] => {
  const places = new Set(groups.filter((group) => group.builtin === "places").map((group) => group.id));
  return entities.filter((entity) => !places.has(entity.group_id)).map((entity) => entity.name);
};

const HYPHEN = /[‐‑-]/;

/** Cada parte del nombre; de una compuesta con guion, también sus mitades. */
const nameParts = (names: readonly string[]) =>
  new Set(names.flatMap(splitWords).flatMap((word) => [word, ...word.split(HYPHEN)]).map(fold));

export type RepeatedWord = { word: string; count: number };

/**
 * Las más usadas en esos textos (las escenas, en orden). En un empate va primero la que aparece antes. `words` dice
 * si hay alguna palabra, se cuente o no.
 */
export function repeatedWords(texts: readonly string[], names: readonly string[]): { words: boolean; top: RepeatedWord[] } {
  const excluded = nameParts(names);
  // Una compuesta cuyas partes son todas nombres («Ana-María») también lo es.
  const isName = (word: string) => word.split(HYPHEN).every((part) => excluded.has(fold(part)));
  // Un Map conserva el orden de la primera aparición, y `sort` es estable.
  const counts = new Map<string, number>();
  let words = false;
  for (const text of texts) {
    for (const word of splitWords(text)) {
      words = true;
      // Las cifras solas no entran.
      if (!/\p{L}/u.test(word) || STOP_WORDS.has(word) || isName(word)) continue;
      counts.set(word, (counts.get(word) ?? 0) + 1);
    }
  }
  const top = [...counts].sort((a, b) => b[1] - a[1]).slice(0, TOP_WORDS);
  return { words, top: top.map(([word, count]) => ({ word, count })) };
}
