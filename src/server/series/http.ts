// Capa HTTP de las sagas. Exige sesión completa en todas las rutas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import { SeriesError, type SeriesErrorCode, type SeriesService } from "./service";

const STATUS: Record<SeriesErrorCode, number> = {
  not_found: 404, invalid_move: 400, stale_move: 409, already_in_series: 409, series_not_empty: 409,
  duplicate_name: 409,
};

const uuid = z.uuid();
const nullableId = z.uuid().nullable().default(null);
const schemas = {
  series: z.object({ name: z.string().trim().min(1, "El nombre es obligatorio").max(200) }),
  addProject: z.object({ projectId: uuid }),
  move: z.object({ afterId: nullableId, beforeId: nullableId }),
};

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. (Copia de la del manuscrito.) */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!uuid.safeParse(value).success) throw new HttpError(404, "not_found", "No encontrado.");
  return value;
}

export function createSeriesHandlers(
  service: SeriesService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  const handler = createHandlerFactory((err) => {
    if (!(err instanceof SeriesError)) return null;
    return errorResponse(STATUS[err.code], err.code, err.message);
  }, "series");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;
  const read = { mutates: false };

  return {
    // /api/series
    listSeries: handler(async (req) => NextResponse.json({ series: await service.listSeries(await userOf(req)) }), read),
    createSeries: handler(async (req) => {
      const userId = await userOf(req);
      const { name } = await readBody(req, schemas.series);
      return NextResponse.json(await service.createSeries(userId, name), { status: 201 });
    }),

    // /api/series/[seriesId]
    getSeries: handler(async (req, ctx: Params<"seriesId">) =>
      NextResponse.json(await service.getSeries(await userOf(req), await idFrom(ctx, "seriesId"))), read),
    renameSeries: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const { name } = await readBody(req, schemas.series);
      return NextResponse.json(await service.renameSeries(userId, await idFrom(ctx, "seriesId"), name));
    }),
    deleteSeries: handler(async (req, ctx: Params<"seriesId">) => {
      await service.deleteSeries(await userOf(req), await idFrom(ctx, "seriesId"));
      return new NextResponse(null, { status: 204 });
    }),

    // /api/series/[seriesId]/projects
    addProject: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const { projectId } = await readBody(req, schemas.addProject);
      const { created, project } = await service.addProject(userId, await idFrom(ctx, "seriesId"), projectId);
      return NextResponse.json(project, { status: created ? 201 : 200 });
    }),

    // /api/series/[seriesId]/projects/[projectId]
    removeProject: handler(async (req, ctx: Params<"seriesId" | "projectId">) => {
      await service.removeProject(await userOf(req), await idFrom(ctx, "seriesId"), await idFrom(ctx, "projectId"));
      return new NextResponse(null, { status: 204 });
    }),

    // /api/series/[seriesId]/projects/[projectId]/move
    moveProject: handler(async (req, ctx: Params<"seriesId" | "projectId">) => {
      const userId = await userOf(req);
      const target = await readBody(req, schemas.move);
      return NextResponse.json(await service.moveProject(
        userId, await idFrom(ctx, "seriesId"), await idFrom(ctx, "projectId"), target,
      ));
    }),
  };
}

export type SeriesHandlers = ReturnType<typeof createSeriesHandlers>;
