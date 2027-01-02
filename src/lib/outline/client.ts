// Llamadas del navegador a la escaleta, comunes a todas sus vistas (ADR 0026). Crear y mover capítulos va por
// `manuscriptApi` (src/lib/manuscript/client.ts).
import { apiRequest } from "../api/client";
import type {
  BookOutline, ChapterPlan, ChapterPlanInput, ColumnsInput, OutlineColumns, SynopsisInput, SynopsisResult,
} from "./types";

export type * from "./types";

export const outlineApi = {
  get: (projectId: string) => apiRequest<BookOutline>("GET", `/api/projects/${projectId}/outline`),
  /** Con `column_not_empty`, `error.usage` dice qué se perdería: se repite con `confirmRemoval`. */
  updateColumns: (projectId: string, input: ColumnsInput) =>
    apiRequest<OutlineColumns>("PATCH", `/api/projects/${projectId}/outline/columns`, input),
  updateChapter: (chapterId: string, input: ChapterPlanInput) =>
    apiRequest<ChapterPlan>("PATCH", `/api/chapters/${chapterId}/outline`, input),
  updateSynopsis: (sceneId: string, input: SynopsisInput) =>
    apiRequest<SynopsisResult>("PATCH", `/api/scenes/${sceneId}/synopsis`, input),
};

export type OutlineApi = typeof outlineApi;
