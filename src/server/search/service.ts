// Buscar un texto en un libro o en una saga. Solo lo vivo: la papelera no aparece.
import type { Sql, TransactionSql } from "postgres";
import type { ChapterNumbering } from "../../lib/editor/chapter-label";
import { seriesExists } from "../entities/repository";
import { getProject } from "../manuscript/repository";
import { createSearchGuard, type SearchGuardOptions } from "./limits";
import * as repo from "./repository";
import { encodeCursor, type SearchParams } from "./schemas";
import { buildFragments, findMatches, likeContains, type Fragment } from "./text";

export class SearchError extends Error {
  constructor(readonly code: "not_found", message: string) {
    super(message);
  }
}

export type SearchResult = {
  books: {
    id: string; title: string; withoutScenes: boolean;
    chapters: {
      id: string; title: string;
      /** Su número entre los capítulos vivos (null si no lleva) y cómo los numera su libro. */
      number: number | null; numbering: ChapterNumbering | null;
      scenes: { id: string; title: string; matchCount: number; fragments: Fragment[] }[];
    }[];
  }[];
  nextCursor: string | null;
  /** En qué se cuenta: capítulos si algún libro del alcance se escribe sin escenas (ADR 0023). */
  unit: "scenes" | "chapters";
  /** Escenas y capítulos encontrados en todas las páginas. `null` con cursor: valen los de la primera. */
  totalScenes: number | null;
  totalChapters: number | null;
};

export function createSearchService({ sql, ...options }: { sql: Sql } & SearchGuardOptions) {
  const guarded = createSearchGuard(sql, options);

  async function search(tx: TransactionSql, scope: repo.SearchScope, { q, limit, cursor }: SearchParams) {
    const zero = cursor ? null : 0;
    const unit = (await repo.hasBookWithoutScenes(tx, scope)) ? "chapters" : "scenes";
    const result: SearchResult = { books: [], nextCursor: null, unit, totalScenes: zero, totalChapters: zero };
    const needle = await repo.normalizeText(tx, q);
    // Una consulta que queda vacía al normalizar (solo tildes sueltas) haría coincidir todo.
    if (needle === "") return result;

    const rows = await repo.searchScenes(tx, scope, likeContains(needle), cursor, limit + 1);
    const page = rows.slice(0, limit);
    if (!cursor) {
      result.totalScenes = rows[0]?.total ?? 0;
      result.totalChapters = rows[0]?.total_chapters ?? 0;
    }
    const table = await repo.loadCharTable(tx, page.map((r) => r.content_text));
    for (const row of page) {
      let book = result.books.at(-1);
      if (book?.id !== row.book_id) {
        book = { id: row.book_id, title: row.book_title, withoutScenes: row.without_scenes, chapters: [] };
        result.books.push(book);
      }
      let chapter = book.chapters.at(-1);
      if (chapter?.id !== row.chapter_id) {
        chapter = {
          id: row.chapter_id, title: row.chapter_title, number: row.chapter_number, numbering: row.chapter_numbering,
          scenes: [],
        };
        book.chapters.push(chapter);
      }
      const matches = findMatches(row.content_text, needle, table);
      chapter.scenes.push({
        id: row.scene_id, title: row.scene_title, matchCount: matches.length,
        fragments: buildFragments(row.content_text, matches),
      });
    }
    const last = page.at(-1);
    if (rows.length > limit && last) {
      result.nextCursor = encodeCursor([last.series_position, last.book_id, last.chapter_position, last.scene_position]);
    }
    return result;
  }

  return {
    searchProject: (userId: string, projectId: string, params: SearchParams) =>
      guarded(userId, async (tx) => {
        if (!(await getProject(tx, projectId))) throw new SearchError("not_found", "Libro no encontrado.");
        return search(tx, { projectId }, params);
      }),

    searchSeries: (userId: string, seriesId: string, params: SearchParams) =>
      guarded(userId, async (tx) => {
        if (!(await seriesExists(tx, seriesId))) throw new SearchError("not_found", "Saga no encontrada.");
        return search(tx, { seriesId }, params);
      }),
  };
}

export type SearchService = ReturnType<typeof createSearchService>;
