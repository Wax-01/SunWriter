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
  book_id: string; book_title: string; series_position: string;
  chapter_id: string; chapter_title: string; chapter_position: string;
  chapter_number: number | null; chapter_numbering: ChapterNumbering | null;
  scene_id: string; scene_title: string; scene_position: string; content_text: string;
  /** Escenas encontradas en total, sin el límite de la página. Solo sin cursor. */
  total?: number;
};

/**
 * Escenas vivas que contienen el patrón, en orden de lectura, a partir de la siguiente al cursor. En la primera
 * página cada fila trae además el total: la consulta ya recorre todas las encontradas para ordenarlas.
 */
export async function searchScenes(
  tx: Tx, scope: SearchScope, pattern: string, cursor: Cursor | undefined, limit: number,
): Promise<SearchRow[]> {
  const inScope = "projectId" in scope ? tx`p.id = ${scope.projectId}` : tx`p.series_id = ${scope.seriesId}`;
  const after = cursor
    ? tx`AND (coalesce(p.series_position, ''), p.id, c.position, s.position)
           > (${cursor[0]}::text, ${cursor[1]}::uuid, ${cursor[2]}::text, ${cursor[3]}::text)`
    : tx``;
  const total = cursor ? tx`` : tx`, count(*) OVER ()::int AS total`;
  return tx<SearchRow[]>`
    SELECT p.id AS book_id, p.title AS book_title, coalesce(p.series_position, '') AS series_position,
           c.id AS chapter_id, c.title AS chapter_title, c.position AS chapter_position,
           ${tx.unsafe(CHAPTER_NUMBER)} AS chapter_number, p.chapter_numbering,
           s.id AS scene_id, s.title AS scene_title, s.position AS scene_position, s.content_text ${total}
    FROM sunwriter.projects p
    JOIN sunwriter.live_scenes s ON s.project_id = p.id
    JOIN sunwriter.live_chapters c ON c.id = s.chapter_id
    WHERE ${inScope} AND s.search_text LIKE ${pattern} ${after}
    ORDER BY coalesce(p.series_position, ''), p.id, c.position, s.position
    LIMIT ${limit}`;
}
