// Capa HTTP de la búsqueda. Exige sesión completa.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError } from "../http/common";
import { SearchLimitError } from "./limits";
import { QUERY_MAX, QUERY_MIN, searchParamsSchema, type SearchParams } from "./schemas";
import { SearchError, type SearchService } from "./service";

const QUERY_ERRORS: Record<string, string> = {
  search_query_too_short: `Escribe al menos ${QUERY_MIN} caracteres para buscar.`,
  search_query_too_long: `La búsqueda admite hasta ${QUERY_MAX} caracteres.`,
};

/** 429 y 503 del freno de búsquedas (también para las apariciones de una ficha). */
export function searchLimitResponse(err: SearchLimitError) {
  const headers = err.retryAfterSeconds ? { "Retry-After": String(err.retryAfterSeconds) } : undefined;
  return errorResponse(err.code === "rate_limited" ? 429 : 503, err.code, err.message, undefined, headers);
}

/** Valida antes de tocar la BD: una petición inválida no gasta del límite. */
function paramsFrom(req: NextRequest): SearchParams {
  const parsed = searchParamsSchema.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const message = issue.path[0] === "q" ? QUERY_ERRORS[issue.message] : undefined;
  if (message) throw new HttpError(400, issue.message, message);
  throw new HttpError(400, "invalid_input", "Datos inválidos.",
    parsed.error.issues.map((i) => ({ field: i.path.join("."), message: "Valor inválido." })));
}

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!z.uuid().safeParse(value).success) throw new HttpError(404, "not_found", "No encontrado.");
  return value;
}

export function createSearchHandlers(
  service: SearchService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  const handler = createHandlerFactory((err) => {
    if (err instanceof SearchLimitError) return searchLimitResponse(err);
    if (err instanceof SearchError) return errorResponse(404, err.code, err.message);
    return null;
  }, "search");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;
  const read = { mutates: false };

  return {
    // /api/projects/[projectId]/search
    searchProject: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      return NextResponse.json(await service.searchProject(userId, id, paramsFrom(req)));
    }, read),
    // /api/series/[seriesId]/search
    searchSeries: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "seriesId");
      return NextResponse.json(await service.searchSeries(userId, id, paramsFrom(req)));
    }, read),
  };
}

export type SearchHandlers = ReturnType<typeof createSearchHandlers>;
