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

/** Lo que se puede cambiar de una ficha: `null` vacía el campo y, en `extra`, borra el valor. */
export type EntityPatch = {
  baseVersion: number;
  name?: string;
  age?: string | null;
  appearance?: string | null;
  personality?: string | null;
  origin?: string | null;
  description?: string | null;
  extra?: Record<string, string | null>;
};

/** Cómo se encontró la ficha en una escena: con una mención, con su nombre escrito a mano o con las dos. */
export type FoundBy = "mention" | "text";

export type AppearanceScene = { id: string; title: string; chapter: { id: string; title: string }; foundBy: FoundBy[] };

export type Appearances = {
  books: { id: string; title: string; scenes: AppearanceScene[] }[];
};

/** Un campo de plantilla por guardar: sin `key` si es nuevo (la pone el servidor). */
export type TemplateFieldInput = { key?: string; label: string; type: TemplateField["type"] };

/** Lo que usan las pantallas de fichas y plantillas, aparte de lo que usa el editor. */
export const entityEditApi = {
  get: entitiesApi.get,
  getTemplate: entitiesApi.getTemplate,
  listAvailable: entitiesApi.listAvailable,
  create: entitiesApi.create,
  createInSeries: (seriesId: string, kind: EntityKind, name: string) =>
    apiRequest<Entity>("POST", `/api/series/${seriesId}/entities`, { kind, name }),
  update: (entityId: string, patch: EntityPatch) => apiRequest<Entity>("PATCH", `/api/entities/${entityId}`, patch),
  remove: (entityId: string) => apiRequest<void>("DELETE", `/api/entities/${entityId}`),
  appearances: (entityId: string) => apiRequest<Appearances>("GET", `/api/entities/${entityId}/scenes`),
  saveTemplate: (kind: EntityKind, baseVersion: number, fields: TemplateFieldInput[]) =>
    apiRequest<Template>("PUT", `/api/templates/${kind}`, { baseVersion, fields }),
};

export type EntityEditApi = typeof entityEditApi;
