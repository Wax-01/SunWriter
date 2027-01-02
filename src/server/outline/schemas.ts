// Validación de las entradas de la escaleta.
import { z } from "zod";
import {
  COLUMN_TYPES, MAX_COLUMN_LABEL, MAX_COLUMNS, MAX_DESCRIPTION, MAX_PLANNED, MAX_STORY_DATE, MAX_SYNOPSIS, MAX_VALUE,
} from "../../lib/outline/types";

/** Tope de la columna integer de Postgres: un número mayor sería un error 500, no un 400. */
const MAX_VERSION = 2_147_483_647;

// Postgres no admite el carácter nulo ni (en jsonb) medias parejas UTF-16: mejor un 400 que un 500.
const text = z.string().refine((s) => s.isWellFormed() && !s.includes("\u0000"), "Contiene caracteres no válidos.");

const baseVersion = z.number().int().positive().max(MAX_VERSION);
const key = z.string().min(1).max(40);
const unique = (values: string[]) => new Set(values).size === values.length;

const column = z.object({
  key: key.optional(),
  label: text.trim().min(1, "El nombre de la columna es obligatorio")
    .max(MAX_COLUMN_LABEL, `El nombre admite hasta ${MAX_COLUMN_LABEL} caracteres`),
  type: z.enum(COLUMN_TYPES),
});

export const columnsSchema = z.object({
  baseVersion,
  columns: z.array(column).max(MAX_COLUMNS, `Se admiten como máximo ${MAX_COLUMNS} columnas`)
    .refine((list) => unique(list.flatMap((c) => c.key ?? [])), "Hay columnas repetidas"),
  confirmRemoval: z.array(key).max(MAX_COLUMNS).default([]),
});

export const chapterPlanSchema = z
  .object({
    baseVersion,
    // Se recorta como en la API del manuscrito: es el mismo dato.
    description: text.trim().max(MAX_DESCRIPTION, `La descripción admite hasta ${MAX_DESCRIPTION} caracteres`).optional(),
    storyDate: text.trim().max(MAX_STORY_DATE, `La fecha admite hasta ${MAX_STORY_DATE} caracteres`).optional(),
    values: z
      .record(key, text.max(MAX_VALUE, `Cada valor admite hasta ${MAX_VALUE} caracteres`).nullable())
      .optional(),
    // En minúsculas, como los devuelve la BD, y sin repetir.
    entityIds: z
      .array(z.uuid().transform((id) => id.toLowerCase()))
      .transform((ids) => [...new Set(ids)])
      .pipe(z.array(z.string()).max(MAX_PLANNED, `Un capítulo admite como máximo ${MAX_PLANNED} fichas`))
      .optional(),
  })
  .refine(
    (b) => [b.description, b.storyDate, b.values, b.entityIds].some((v) => v !== undefined),
    "Indica al menos un dato del capítulo",
  );

export const synopsisSchema = z.object({
  baseVersion,
  synopsis: text.max(MAX_SYNOPSIS, `La sinopsis admite hasta ${MAX_SYNOPSIS} caracteres`),
});

export type ColumnsChange = z.output<typeof columnsSchema>;
export type ChapterPlanChange = z.output<typeof chapterPlanSchema>;
export type SynopsisChange = z.output<typeof synopsisSchema>;
