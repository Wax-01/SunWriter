// Llamadas del navegador a las fichas y plantillas. Los campos siguen la forma exacta de la API (ver
// src/server/entities/). Solo se importan tipos del servidor: sus esquemas usan `node:crypto`.
import { apiRequest } from "../api/client";
import type { EntityKind, TemplateField } from "@/server/entities/schemas";

export type { EntityKind, TemplateField };

export type Entity = {
  id: string;
  kind: EntityKind;
  project_id: string | null;
  series_id: string | null;
  name: string;
  age?: string | null;
  appearance?: string | null;
  personality?: string | null;
  origin?: string | null;
  description?: string | null;
  extra: Record<string, string>;
  version: number;
  /** Solo en la lista de disponibles: del libro o de su saga. */
  source?: "project" | "series";
};

export type Template = { kind: EntityKind; fields: TemplateField[]; version: number };

export const entitiesApi = {
  listAvailable: (projectId: string) =>
    apiRequest<{ entities: Entity[] }>("GET", `/api/projects/${projectId}/entities/available`),
  get: (entityId: string) => apiRequest<Entity>("GET", `/api/entities/${entityId}`),
  getTemplate: (kind: EntityKind) => apiRequest<Template>("GET", `/api/templates/${kind}`),
  create: (projectId: string, kind: EntityKind, name: string) =>
    apiRequest<Entity>("POST", `/api/projects/${projectId}/entities`, { kind, name }),
};

export type EntitiesApi = typeof entitiesApi;
