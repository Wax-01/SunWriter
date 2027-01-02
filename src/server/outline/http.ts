// Capa HTTP de la escaleta. Exige sesión completa en todas las rutas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import { chapterPlanSchema, columnsSchema, synopsisSchema } from "./schemas";
import { OutlineError, type OutlineErrorCode, type OutlineService } from "./service";

const STATUS: Record<OutlineErrorCode, number> = {
  not_found: 404, version_conflict: 409, invalid_entity: 400, unknown_column: 400, column_not_empty: 409,
};

/** Holgado: veinte columnas llenas pasan del límite común. */
const MAX_CHAPTER_BYTES = 1024 * 1024;

const uuid = z.uuid();

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!uuid.safeParse(value).success) throw new HttpError(404, "not_found", "No encontrado.");
  return value;
}

export function createOutlineHandlers(
  service: OutlineService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  const handler = createHandlerFactory((err) => {
    if (!(err instanceof OutlineError)) return null;
    return errorResponse(STATUS[err.code], err.code, err.message, err.details);
  }, "outline");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;

  return {
    // /api/projects/[projectId]/outline
    getOutline: handler(async (req, ctx: Params<"projectId">) =>
      NextResponse.json(await service.getOutline(await userOf(req), await idFrom(ctx, "projectId"))), { mutates: false }),
    // /api/projects/[projectId]/outline/columns
    updateColumns: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      return NextResponse.json(await service.updateColumns(userId, id, await readBody(req, columnsSchema)));
    }),
    // /api/chapters/[chapterId]/outline
    updateChapter: handler(async (req, ctx: Params<"chapterId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "chapterId");
      const input = await readBody(req, chapterPlanSchema, { maxBytes: MAX_CHAPTER_BYTES });
      return NextResponse.json(await service.updateChapter(userId, id, input));
    }),
    // /api/scenes/[sceneId]/synopsis
    updateSynopsis: handler(async (req, ctx: Params<"sceneId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "sceneId");
      return NextResponse.json(await service.updateSynopsis(userId, id, await readBody(req, synopsisSchema)));
    }),
  };
}

export type OutlineHandlers = ReturnType<typeof createOutlineHandlers>;
