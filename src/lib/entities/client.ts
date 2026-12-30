// Llamadas del navegador a las fichas, sus grupos y sus tipos. Las formas son exactamente las de la API (ver
// src/server/entities/). Solo se importan tipos del servidor: sus esquemas usan `node:crypto`.
import { apiRequest } from "../api/client";
import type { ChapterNumbering } from "../editor/chapter-label";
import type { Neighbors } from "../manuscript/client";
import type { FieldBuiltin, GroupBuiltin, TemplateField, TemplateFieldInput } from "@/server/entities/schemas";

export type { FieldBuiltin, GroupBuiltin, TemplateField, TemplateFieldInput };

export type EntityType = { id: string; group_id: string; name: string; fields: TemplateField[]; version: number };

/** Uno de `name` y `builtin` es null: sin renombrar, el nombre lo pone la interfaz según el idioma. */
export type Group = {
  id: string;
  project_id: string | null;
  series_id: string | null;
  name: string | null;
  builtin: GroupBuiltin | null;
  fields: TemplateField[];
  version: number;
  types: EntityType[];
};

/** Un valor guardado de un campo que la ficha ya no tiene. `label` y `builtin` null: no se sabe cómo se llamaba. */
export type Surplus = { key: string; label: string | null; builtin: FieldBuiltin | null; type: TemplateField["type"] };

export type Entity = {
  id: string;
  group_id: string;
  type_id: string | null;
  project_id: string | null;
  series_id: string | null;
  name: string;
  extra: Record<string, string>;
  surplus: Surplus[];
  version: number;
};

/** Cuántas fichas tiene un grupo, cada tipo, y cuántas tienen texto en cada campo. */
export type GroupUsage = { entities: number; types: Record<string, number>; fields: Record<string, number> };

/** La plantilla de un grupo o de un tipo. */
export type Template = { fields: TemplateField[]; version: number };

/** Lo que usan el editor y la biblioteca. */
export const entitiesApi = {
  list: (projectId: string) => apiRequest<{ entities: Entity[] }>("GET", `/api/projects/${projectId}/entities`),
  listGroups: (projectId: string) => apiRequest<{ groups: Group[] }>("GET", `/api/projects/${projectId}/groups`),
  get: (entityId: string) => apiRequest<Entity>("GET", `/api/entities/${entityId}`),
  create: (projectId: string, groupId: string, name: string, typeId: string | null = null) =>
    apiRequest<Entity>("POST", `/api/projects/${projectId}/entities`, { name, groupId, typeId }),
};

export type EntitiesApi = typeof entitiesApi;

/** Lo que se puede cambiar de una ficha: en `extra`, `null` borra el valor. */
export type EntityPatch = {
  baseVersion: number;
  name?: string;
  groupId?: string;
  typeId?: string | null;
  extra?: Record<string, string | null>;
};

/** Cómo se encontró la ficha en una escena: con una mención, con su nombre escrito a mano o con las dos. */
export type FoundBy = "mention" | "text";

export type AppearanceScene = { id: string; title: string; chapter: { id: string; title: string; number: number | null; numbering: ChapterNumbering | null }; foundBy: FoundBy[] };

export type Appearances = {
  books: { id: string; title: string; withoutScenes: boolean; scenes: AppearanceScene[] }[];
};

/** Nombre y/o plantilla (que se reemplaza entera). Sin `name` no se toca: así un nombre por defecto se sigue traduciendo. */
export type TemplatePatch = { baseVersion: number; name?: string; fields?: TemplateFieldInput[] };

/** Lo que usan las pantallas de fichas y de grupos, además de lo que usa el editor. */
export const entityEditApi = {
  ...entitiesApi,
  update: (entityId: string, patch: EntityPatch) => apiRequest<Entity>("PATCH", `/api/entities/${entityId}`, patch),
  remove: (entityId: string) => apiRequest<void>("DELETE", `/api/entities/${entityId}`),
  appearances: (entityId: string) => apiRequest<Appearances>("GET", `/api/entities/${entityId}/scenes`),

  createGroup: (projectId: string, name: string) =>
    apiRequest<Group>("POST", `/api/projects/${projectId}/groups`, { name }),
  copyGroups: (projectId: string, fromProjectId: string) =>
    apiRequest<{ groups: Group[] }>("POST", `/api/projects/${projectId}/groups/copy`, { fromProjectId }),
  updateGroup: (groupId: string, patch: TemplatePatch) => apiRequest<Group>("PATCH", `/api/groups/${groupId}`, patch),
  moveGroup: (groupId: string, neighbors: Neighbors) =>
    apiRequest<{ groups: Group[] }>("POST", `/api/groups/${groupId}/move`, neighbors),
  deleteGroup: (groupId: string, moveTo?: string) =>
    apiRequest<void>("DELETE", `/api/groups/${groupId}${moveTo ? `?moveTo=${moveTo}` : ""}`),
  getUsage: (groupId: string) => apiRequest<GroupUsage>("GET", `/api/groups/${groupId}/usage`),
  createType: (groupId: string, name: string) =>
    apiRequest<EntityType>("POST", `/api/groups/${groupId}/types`, { name }),
  updateType: (typeId: string, patch: TemplatePatch) => apiRequest<EntityType>("PATCH", `/api/types/${typeId}`, patch),
  moveType: (typeId: string, neighbors: Neighbors) =>
    apiRequest<Group>("POST", `/api/types/${typeId}/move`, neighbors),
  deleteType: (typeId: string) => apiRequest<void>("DELETE", `/api/types/${typeId}`),
};

export type EntityEditApi = typeof entityEditApi;
