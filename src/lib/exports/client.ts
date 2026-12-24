// Llamadas del navegador a la exportación (ADR 0011). Los campos siguen la forma exacta de la API
// (src/server/exports/): las fechas llegan como texto ISO.
import { apiDownload, apiRequest } from "../api/client";
import type { ExportFormat, ExportLocale } from "@/server/exports/format";

export type { ExportFormat, ExportLocale };

export type ExportOptions = { format: ExportFormat; locale: ExportLocale; includeAuthor: boolean };

export type ExportJob = ExportOptions & {
  id: string;
  projectId: string;
  status: "pending" | "processing" | "done" | "failed";
  createdAt: string;
  finishedAt: string | null;
  expiresAt: string | null;
  error: { code: string } | null;
  downloadable: boolean;
};

export const exportsApi = {
  create: (projectId: string, options: ExportOptions) =>
    apiRequest<ExportJob>("POST", `/api/projects/${projectId}/exports`, options),
  list: (projectId: string) => apiRequest<{ exports: ExportJob[] }>("GET", `/api/projects/${projectId}/exports`),
  get: (exportId: string) => apiRequest<ExportJob>("GET", `/api/exports/${exportId}`),
  download: (exportId: string) => apiDownload(`/api/exports/${exportId}/file`),
};

export type ExportsApi = typeof exportsApi;
