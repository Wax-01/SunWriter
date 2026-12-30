// Capa HTTP de fichas, grupos y tipos. Exige sesión completa en todas las rutas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import { searchLimitResponse } from "../search/http";
import { SearchLimitError } from "../search/limits";
import {
  copyGroupsSchema, createEntitySchema, createGroupSchema, createTypeSchema, moveSchema, updateEntitySchema,
  updateTemplateSchema,
} from "./schemas";
import { EntityError, type EntityErrorCode, type EntityService } from "./service";

const STATUS: Record<EntityErrorCode, number> = {
  not_found: 404, version_conflict: 409, invalid_input: 400, invalid_extra: 400, invalid_template: 400,
  duplicate_name: 409, limit_reached: 409, last_group: 409, group_not_empty: 409, invalid_move: 400, stale_move: 409,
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

/** Parámetro de consulta opcional que debe ser un id: lo demás es un error del cliente (400). */
function idQuery(req: NextRequest, field: string): string | undefined {
  const value = req.nextUrl.searchParams.get(field);
  if (value === null) return undefined;
  if (!uuid.safeParse(value).success) {
    throw new HttpError(400, "invalid_input", "Datos inválidos.", [{ field, message: "Debe ser un id." }]);
  }
  return value.toLowerCase();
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
      return NextResponse.json({ entities: await service.listProjectEntities(userId, id, idQuery(req, "groupId")) });
    }, read),
    createProjectEntity: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      const input = await readBody(req, createEntitySchema);
      return NextResponse.json(await service.createProjectEntity(userId, id, input), { status: 201 });
    }),

    // /api/series/[seriesId]/entities
    listSeriesEntities: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "seriesId");
      return NextResponse.json({ entities: await service.listSeriesEntities(userId, id, idQuery(req, "groupId")) });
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

    // /api/projects/[projectId]/groups
    listProjectGroups: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      return NextResponse.json({ groups: await service.listProjectGroups(userId, await idFrom(ctx, "projectId")) });
    }, read),
    createProjectGroup: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      const { name } = await readBody(req, createGroupSchema);
      return NextResponse.json(await service.createProjectGroup(userId, id, name), { status: 201 });
    }),
    // /api/projects/[projectId]/groups/copy
    copyProjectGroups: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "projectId");
      const { fromProjectId } = await readBody(req, copyGroupsSchema);
      return NextResponse.json({ groups: await service.copyProjectGroups(userId, id, fromProjectId) });
    }),

    // /api/series/[seriesId]/groups
    listSeriesGroups: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      return NextResponse.json({ groups: await service.listSeriesGroups(userId, await idFrom(ctx, "seriesId")) });
    }, read),
    createSeriesGroup: handler(async (req, ctx: Params<"seriesId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "seriesId");
      const { name } = await readBody(req, createGroupSchema);
      return NextResponse.json(await service.createSeriesGroup(userId, id, name), { status: 201 });
    }),

    // /api/groups/[groupId]
    getGroup: handler(async (req, ctx: Params<"groupId">) =>
      NextResponse.json(await service.getGroup(await userOf(req), await idFrom(ctx, "groupId"))), read),
    updateGroup: handler(async (req, ctx: Params<"groupId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "groupId");
      const input = await readBody(req, updateTemplateSchema);
      return NextResponse.json(await service.updateGroup(userId, id, input));
    }),
    deleteGroup: handler(async (req, ctx: Params<"groupId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "groupId");
      await service.deleteGroup(userId, id, idQuery(req, "moveTo"));
      return new NextResponse(null, { status: 204 });
    }),
    // /api/groups/[groupId]/usage
    getGroupUsage: handler(async (req, ctx: Params<"groupId">) =>
      NextResponse.json(await service.getGroupUsage(await userOf(req), await idFrom(ctx, "groupId"))), read),
    // /api/groups/[groupId]/move
    moveGroup: handler(async (req, ctx: Params<"groupId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "groupId");
      const target = await readBody(req, moveSchema);
      return NextResponse.json({ groups: await service.moveGroup(userId, id, target) });
    }),
    // /api/groups/[groupId]/types
    createType: handler(async (req, ctx: Params<"groupId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "groupId");
      const { name } = await readBody(req, createTypeSchema);
      return NextResponse.json(await service.createType(userId, id, name), { status: 201 });
    }),

    // /api/types/[typeId]
    updateType: handler(async (req, ctx: Params<"typeId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "typeId");
      const input = await readBody(req, updateTemplateSchema);
      return NextResponse.json(await service.updateType(userId, id, input));
    }),
    deleteType: handler(async (req, ctx: Params<"typeId">) => {
      await service.deleteType(await userOf(req), await idFrom(ctx, "typeId"));
      return new NextResponse(null, { status: 204 });
    }),
    // /api/types/[typeId]/move
    moveType: handler(async (req, ctx: Params<"typeId">) => {
      const userId = await userOf(req);
      const id = await idFrom(ctx, "typeId");
      const target = await readBody(req, moveSchema);
      return NextResponse.json(await service.moveType(userId, id, target));
    }),
  };
}

export type EntityHandlers = ReturnType<typeof createEntityHandlers>;
