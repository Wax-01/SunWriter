// El contrato de la API de la escaleta (ADR 0026): lo que devuelve el servidor y reciben todas las vistas. Solo tipos
// y límites: lo usan el navegador y el servidor.
import type { ChapterNumbering } from "../editor/chapter-label";
import type { GroupBuiltin } from "@/server/entities/schemas";

export const MAX_COLUMNS = 20;
export const MAX_COLUMN_LABEL = 100;
export const MAX_VALUE = 10_000;
export const MAX_STORY_DATE = 200;
export const MAX_DESCRIPTION = 2000;
export const MAX_SYNOPSIS = 5000;
export const MAX_PLANNED = 100;

export const COLUMN_TYPES = ["text", "long_text"] as const;
export type ColumnType = (typeof COLUMN_TYPES)[number];

/** `key` no cambia al renombrar ni al reordenar: los valores van colgados de ella. */
export type OutlineColumn = { key: string; label: string; type: ColumnType };

/** Uno de `name` y `builtin` es null, como en los grupos de fichas. */
export type OutlineGroup = { id: string; name: string | null; builtin: GroupBuiltin | null };

export type OutlineEntity = { id: string; groupId: string; typeId: string | null; name: string };

export type OutlineScene = { id: string; title: string; synopsis: string; synopsisVersion: number };

/** Lo planeado de un capítulo: es lo que devuelve su PATCH. */
export type ChapterPlan = {
  id: string;
  /** «Qué pasa»: la descripción del capítulo. */
  description: string;
  storyDate: string;
  /** Solo las columnas con valor, por su key. */
  values: Record<string, string>;
  plannedEntityIds: string[];
  version: number;
};

export type OutlineChapter = ChapterPlan & {
  title: string;
  numbered: boolean;
  /** Fichas mencionadas en sus escenas vivas. */
  mentionedEntityIds: string[];
  scenes: OutlineScene[];
};

export type OutlineColumns = { columns: OutlineColumn[]; columnsVersion: number };

export type BookOutline = OutlineColumns & {
  project: {
    id: string;
    title: string;
    seriesId: string | null;
    chapterNumbering: ChapterNumbering | null;
    withoutScenes: boolean;
  };
  /** En el orden del libro o de su saga. */
  groups: OutlineGroup[];
  /** Por nombre. */
  entities: OutlineEntity[];
  /** En orden de lectura. */
  chapters: OutlineChapter[];
};

export type ColumnsInput = {
  baseVersion: number;
  /** La lista entera, en orden. Sin `key` es una columna nueva. */
  columns: { key?: string; label: string; type: ColumnType }[];
  /** Keys de las columnas con contenido que se quitan a sabiendas. */
  confirmRemoval?: string[];
};

/** Solo cambia lo que viene. En `values`, `null` o "" borran el valor; `entityIds` reemplaza la lista entera. */
export type ChapterPlanInput = {
  baseVersion: number;
  description?: string;
  storyDate?: string;
  values?: Record<string, string | null>;
  entityIds?: string[];
};

export type SynopsisInput = { baseVersion: number; synopsis: string };
export type SynopsisResult = { id: string; synopsis: string; synopsisVersion: number };
