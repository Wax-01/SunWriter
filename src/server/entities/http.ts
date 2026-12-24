// Capa HTTP de fichas y plantillas. Exige sesión completa en todas las rutas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import { searchLimitResponse } from "../search/http";
import { SearchLimitError } from "../search/limits";
import { createEntitySchema, kindSchema, saveTemplateSchema, updateEntitySchema, type EntityKind } from "./schemas";
import { EntityError, type EntityErrorCode, type EntityService } from "./service";

const STATUS: Record<EntityErrorCode, number> = {
  not_found: 404, version_conflict: 409, invalid_input: 400, invalid_extra: 400, invalid_template: 400,
};

const uuid = z.uuid();
const notFound = () => new HttpError(404, "not_found", "No encontrado.");

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!uuid.safeParse(value).success) throw notFound();
  return value;
}

/** El tipo en la ruta identifica un recurso: uno desconocido no existe (404). */
async function kindFromPath(ctx: Params<"kind">): Promise<EntityKind> {
  const parsed = kindSchema.safeParse((await ctx.params).kind);
  if (!parsed.success) throw notFound();
  return parsed.data;
}

/** El filtro ?kind= es una entrada del cliente: uno desconocido es un error (400). */
function kindFilter(req: NextRequest): EntityKind | undefined {
  const value = req.nextUrl.searchParams.get("kind");
  if (value === null) return undefined;
  const parsed = kindSchema.safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, "invalid_input", "Datos inválidos.", [{ field: "kind", message: "Usa character o place." }]);
  }
  return parsed.data;
}

export function createEntityHandlers(
  service: EntityService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  const handler = createHandlerFactory((err) => {
    if (err instanceof SearchLimitError) return searchLimitResponse(err);
    if (!(err instanceof EntityError)) return null;
    return errorResponse(STATUS[err.code], err.code, err.message, err.details);
  }, "entities");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;
  const read = { mutates: false };

  return {
    // /api/projects/[projectId]/entities
    listProjectEntities: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      return NextResponse.json({ entities: await service.listProjectEntities(userId, id, kindFilter(req)) });
    }, read),
    createProjectEntity: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      const input = await readBody(req, createEntitySchema);
      return NextResponse.json(await service.createProjectEntity(userId, id, input), { status: 201 });
    }),

    // /api/projects/[projectId]/entities/available
    listAvailableEntities: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      return NextResponse.json({ entities: await service.listAvailableEntities(userId, id, kindFilter(req)) });
    }, read),

    // /api/series/[seriesId]/entities
    listSeriesEntities: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "seriesId");
      return NextResponse.json({ entities: await service.listSeriesEntities(userId, id, kindFilter(req)) });
    }, read),
    createSeriesEntity: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "seriesId");
      const input = await readBody(req, createEntitySchema);
      return NextResponse.json(await service.createSeriesEntity(userId, id, input), { status: 201 });
    }),

    // /api/entities/[entityId]
    getEntity: handler(async (req, ctx: Params<"entityId">) =>
      NextResponse.json(await service.getEntity(await userOf(req), await idFrom(ctx, "entityId"))), read),
    // /api/entities/[entityId]/scenes
    listEntityScenes: handler(async (req, ctx: Params<"entityId">) =>
      NextResponse.json(await service.listEntityScenes(await userOf(req), await idFrom(ctx, "entityId"))), read),
    updateEntity: handler(async (req, ctx: Params<"entityId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "entityId");
      const input = await readBody(req, updateEntitySchema);
      return NextResponse.json(await service.updateEntity(userId, id, input));
    }),
    deleteEntity: handler(async (req, ctx: Params<"entityId">) => {
      await service.deleteEntity(await userOf(req), await idFrom(ctx, "entityId"));
      return new NextResponse(null, { status: 204 });
    }),

    // /api/templates/[kind]
    getTemplate: handler(async (req, ctx: Params<"kind">) => {
      const userId = await userOf(req);
      return NextResponse.json(await service.getTemplate(userId, await kindFromPath(ctx)));
    }, read),
    saveTemplate: handler(async (req, ctx: Params<"kind">) => {
      const userId = await userOf(req);
      const kind = await kindFromPath(ctx);
      const input = await readBody(req, saveTemplateSchema);
      return NextResponse.json(await service.saveTemplate(userId, kind, input));
    }),
  };
}

export type EntityHandlers = ReturnType<typeof createEntityHandlers>;
