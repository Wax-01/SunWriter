// Llamadas del navegador a la búsqueda (ADR 0012). Solo se importan tipos del servidor.
import { apiRequest } from "../api/client";
import type { SearchResult } from "@/server/search/service";
import type { Fragment, Range } from "@/server/search/text";

export type { SearchResult, Fragment, Range };
export type SearchBook = SearchResult["books"][number];
export type SearchChapter = SearchBook["chapters"][number];
export type SearchScene = SearchChapter["scenes"][number];

export type SearchScope = { projectId: string } | { seriesId: string };

export function searchText(scope: SearchScope, q: string, cursor?: string | null, signal?: AbortSignal) {
  const base = "projectId" in scope ? `/api/projects/${scope.projectId}` : `/api/series/${scope.seriesId}`;
  const params = new URLSearchParams({ q });
  if (cursor) params.set("cursor", cursor);
  return apiRequest<SearchResult>("GET", `${base}/search?${params}`, undefined, signal);
}
