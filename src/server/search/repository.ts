// SQL de la búsqueda. Como en el resto, todo recibe la transacción de withUser(): RLS filtra por dueño y lo
// ajeno "no existe". Sin índice de texto: se filtra por libro y luego se recorre search_text (ADR 0012).
import type { TransactionSql } from "postgres";
import type { ChapterNumbering } from "../../lib/editor/chapter-label";
import { CHAPTER_NUMBER } from "../manuscript/repository";
import type { Cursor } from "./schemas";
import { nonAsciiChars, type CharTable } from "./text";

type Tx = TransactionSql;

/** La regla de normalización de la BD, para la consulta o el nombre que se busca. */
export async function normalizeText(tx: Tx, value: string): Promise<string> {
  const [row] = await tx<{ value: string }[]>`SELECT sunwriter.normalize_text(${value}) AS value`;
  return row.value;
}

/** Cómo queda cada carácter no ASCII de esos textos, con la misma regla que la columna search_text. */
export async function loadCharTable(tx: Tx, texts: string[]): Promise<CharTable> {
  const chars = nonAsciiChars(texts);
  if (chars.length === 0) return new Map();
  const rows = await tx<{ ch: string; value: string }[]>`
    SELECT ch, sunwriter.normalize_text(ch) AS value FROM unnest(${chars}::text[]) AS ch`;
  return new Map(rows.map((r) => [r.ch, r.value]));
}

export type SearchScope = { projectId: string } | { seriesId: string };

export type SearchRow = {
  book_id: string; book_title: string; series_position: string; without_scenes: boolean;
  chapter_id: string; chapter_title: string; chapter_position: string;
  chapter_number: number | null; chapter_numbering: ChapterNumbering | null;
  scene_id: string; scene_title: string; scene_position: string; content_text: string;
  /** Escenas y capítulos encontrados en total, sin el límite de la página. Solo sin cursor. */
  total?: number;
  total_chapters?: number;
};

const inScope = (tx: Tx, scope: SearchScope) =>
  "projectId" in scope ? tx`p.id = ${scope.projectId}` : tx`p.series_id = ${scope.seriesId}`;

/** Si algún libro del alcance se escribe sin escenas: entonces los resultados se cuentan en capítulos (ADR 0023). */
export async function hasBookWithoutScenes(tx: Tx, scope: SearchScope): Promise<boolean> {
  const [{ found }] = await tx<{ found: boolean }[]>`
    SELECT EXISTS (SELECT 1 FROM sunwriter.projects p WHERE ${inScope(tx, scope)} AND p.without_scenes) AS found`;
  return found;
}

/**
 * Escenas vivas que contienen el patrón, en orden de lectura, a partir de la siguiente al cursor. En la primera
 * página cada fila trae además el total: la consulta ya recorre todas las encontradas para ordenarlas.
 */
export async function searchScenes(
  tx: Tx, scope: SearchScope, pattern: string, cursor: Cursor | undefined, limit: number,
): Promise<SearchRow[]> {
  const after = cursor
    ? tx`AND (coalesce(p.series_position, ''), p.id, c.position, s.position)
           > (${cursor[0]}::text, ${cursor[1]}::uuid, ${cursor[2]}::text, ${cursor[3]}::text)`
    : tx``;
  // nth_in_chapter permite contar capítulos con una ventana: count(DISTINCT …) OVER () no existe en Postgres.
  const total = cursor
    ? tx``
    : tx`, count(*) OVER ()::int AS total, count(*) FILTER (WHERE nth_in_chapter = 1) OVER ()::int AS total_chapters`;
  return tx<SearchRow[]>`
    SELECT found.* ${total}
    FROM (
      SELECT p.id AS book_id, p.title AS book_title, coalesce(p.series_position, '') AS series_position, p.without_scenes,
             c.id AS chapter_id, c.title AS chapter_title, c.position AS chapter_position,
             ${tx.unsafe(CHAPTER_NUMBER)} AS chapter_number, p.chapter_numbering,
             s.id AS scene_id, s.title AS scene_title, s.position AS scene_position, s.content_text,
             row_number() OVER (PARTITION BY s.chapter_id ORDER BY s.position) AS nth_in_chapter
      FROM sunwriter.projects p
      JOIN sunwriter.live_scenes s ON s.project_id = p.id
      JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
      WHERE ${inScope(tx, scope)} AND s.search_text LIKE ${pattern} ${after}
    ) AS found
    ORDER BY series_position, book_id, chapter_position, scene_position
    LIMIT ${limit}`;
}
