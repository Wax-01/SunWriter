// Llamadas del navegador al manuscrito, la papelera y las preferencias. Los campos siguen la forma exacta de la
// API (ver src/server/manuscript/): las fechas llegan como texto ISO.
import { apiRequest } from "../api/client";
import type { DocNode } from "@/server/manuscript/content";
import type { Preferences } from "@/server/preferences/schemas";

export type { DocNode, Preferences };

export type Project = { id: string; title: string; series_id: string | null; created_at: string; updated_at: string };
export type Chapter = { id: string; project_id: string; title: string; position: string };
export type SceneMeta = {
  id: string;
  project_id: string;
  chapter_id: string;
  title: string;
  synopsis: string;
  position: string;
  version: number;
  word_count: number;
  updated_at: string;
};
export type Scene = SceneMeta & { content: DocNode };
export type OutlineChapter = Chapter & { scenes: SceneMeta[] };
export type Outline = { project: Project; chapters: OutlineChapter[] };
/** El libro entero con sus textos, en orden de lectura. */
export type Manuscript = { project: Project; chapters: (Chapter & { scenes: Scene[] })[] };

export type SavedContent = {
  version: number;
  updatedAt: string;
  wordCount: number;
  /** Menciones a fichas que no existen o no se pueden usar en este libro. */
  ignoredMentions: string[];
};
export type Neighbors = { afterId: string | null; beforeId: string | null };

export type Trash = {
  chapters: { id: string; title: string; deletedAt: string; restorableUntil: string; scenes: { id: string; title: string }[] }[];
  scenes: {
    id: string;
    title: string;
    deletedAt: string;
    restorableUntil: string;
    chapter: { id: string; title: string; deleted: boolean };
  }[];
};

export const manuscriptApi = {
  listProjects: () => apiRequest<{ projects: Project[] }>("GET", "/api/projects"),
  createProject: (title: string) => apiRequest<Project>("POST", "/api/projects", { title }),
  getOutline: (projectId: string) => apiRequest<Outline>("GET", `/api/projects/${projectId}`),
  getManuscript: (projectId: string) => apiRequest<Manuscript>("GET", `/api/projects/${projectId}/manuscript`),
  listTrash: (projectId: string) => apiRequest<Trash>("GET", `/api/projects/${projectId}/trash`),

  createChapter: (projectId: string, title = "") => apiRequest<Chapter>("POST", `/api/projects/${projectId}/chapters`, { title }),
  renameChapter: (id: string, title: string) => apiRequest<Chapter>("PATCH", `/api/chapters/${id}`, { title }),
  deleteChapter: (id: string) => apiRequest<{ id: string; sceneIds: string[] }>("DELETE", `/api/chapters/${id}`),
  restoreChapter: (id: string) => apiRequest<{ id: string; sceneIds: string[] }>("POST", `/api/chapters/${id}/restore`),
  moveChapter: (id: string, target: Neighbors) => apiRequest<Chapter>("POST", `/api/chapters/${id}/move`, target),

  createScene: (chapterId: string, title = "") => apiRequest<SceneMeta>("POST", `/api/chapters/${chapterId}/scenes`, { title }),
  getScene: (id: string) => apiRequest<Scene>("GET", `/api/scenes/${id}`),
  renameScene: (id: string, title: string) => apiRequest<Scene>("PATCH", `/api/scenes/${id}`, { title }),
  deleteScene: (id: string) => apiRequest<{ id: string }>("DELETE", `/api/scenes/${id}`),
  restoreScene: (id: string) => apiRequest<{ id: string; chapterId: string }>("POST", `/api/scenes/${id}/restore`),
  moveScene: (id: string, target: Neighbors) => apiRequest<{ id: string }>("POST", `/api/scenes/${id}/move`, target),
  saveContent: (id: string, content: DocNode, baseVersion: number) =>
    apiRequest<SavedContent>("PUT", `/api/scenes/${id}/content`, { content, baseVersion }),
  /** Copia en el historial del texto que el servidor tiene ahora. */
  createVersion: (sceneId: string) => apiRequest<{ id: string }>("POST", `/api/scenes/${sceneId}/versions`),

  updatePreferences: (patch: Partial<Preferences>) => apiRequest<Preferences>("PATCH", "/api/me/preferences", patch),
};

export type ManuscriptApi = typeof manuscriptApi;
