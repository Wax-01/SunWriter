// Entradas de la búsqueda. Las cifras son decisiones de producto, no salen de datos de uso (ADR 0012).
import { z } from "zod";
import { cleanQuery } from "./text";

export const QUERY_MIN = 2;
export const QUERY_MAX = 100;
export const PAGE_DEFAULT = 20;
export const PAGE_MAX = 50;

/** Última escena de la página: posición del libro en la saga, libro, capítulo y escena. */
const cursorTuple = z.tuple([
  z.string().max(200), z.uuid(), z.string().max(200), z.string().max(200),
]).refine((parts) => parts.every((p) => !p.includes("\0")));
export type Cursor = z.infer<typeof cursorTuple>;

export const encodeCursor = (cursor: Cursor) => Buffer.from(JSON.stringify(cursor)).toString("base64url");

const cursorSchema = z.string().max(1000).transform((value, ctx) => {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as unknown;
  } catch {
    ctx.addIssue({ code: "custom", message: "Cursor inválido." });
    return z.NEVER;
  }
}).pipe(cursorTuple);

// Se cuenta por caracteres (no por unidades UTF-16). El mensaje de cada regla es el code de la API.
const length = (q: string) => Array.from(q).length;
const querySchema = z.string().default("").transform(cleanQuery).pipe(
  z.string()
    .refine((q) => !q.includes("\0"), { message: "invalid_input", abort: true })
    .refine((q) => length(q) >= QUERY_MIN, "search_query_too_short")
    .refine((q) => length(q) <= QUERY_MAX, "search_query_too_long"),
);

export const searchParamsSchema = z.object({
  q: querySchema,
  limit: z.string().regex(/^\d{1,3}$/).transform(Number).pipe(z.number().min(1).max(PAGE_MAX)).default(PAGE_DEFAULT),
  cursor: cursorSchema.optional(),
});
export type SearchParams = z.infer<typeof searchParamsSchema>;
