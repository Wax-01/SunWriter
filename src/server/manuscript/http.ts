// Capa HTTP del manuscrito. Exige sesión completa en todas las rutas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import { ManuscriptError, type ManuscriptErrorCode, type ManuscriptService } from "./service";

const STATUS: Record<ManuscriptErrorCode, number> = {
  not_found: 404, version_conflict: 409, invalid_move: 400, stale_move: 409, invalid_document: 400, chapter_deleted: 409,
};

/** Tope del cuerpo al guardar una escena. Holgado: una escena muy larga en JSON de TipTap ocupa mucho menos. */
const MAX_SCENE_BYTES = 2 * 1024 * 1024;

const uuid = z.uuid();
const nullableId = z.uuid().nullable().default(null);
const schemas = {
  projectTitle: z.object({ title: z.string().trim().min(1, "El título es obligatorio").max(200) }),
  chapterTitle: z.object({ title: z.string().trim().max(200).default("") }),
  sceneCreate: z.object({ title: z.string().trim().max(200).default("") }),
  sceneMeta: z
    .object({ title: z.string().trim().max(200).optional(), synopsis: z.string().max(5000).optional() })
    .refine((m) => m.title !== undefined || m.synopsis !== undefined, "Indica title o synopsis"),
  content: z.object({ content: z.unknown(), baseVersion: z.number().int().positive() }),
  move: z.object({ afterId: nullableId, beforeId: nullableId }),
  restore: z.object({ baseVersion: z.number().int().positive() }),
};

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!uuid.safeParse(value).success) throw new HttpError(404, "not_found", "No encontrado.");
  return value;
}

export function createManuscriptHandlers(
  service: ManuscriptService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  const handler = createHandlerFactory((err) => {
    if (!(err instanceof ManuscriptError)) return null;
    return errorResponse(STATUS[err.code], err.code, err.message, err.details);
  }, "manuscript");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;
  const read = { mutates: false };

  return {
    // /api/projects
    listProjects: handler(async (req) => NextResponse.json({ projects: await service.listProjects(await userOf(req)) }), read),
    createProject: handler(async (req) => {
      const userId = await userOf(req);
      const { title } = await readBody(req, schemas.projectTitle);
      return NextResponse.json(await service.createProject(userId, title), { status: 201 });
    }),

    // /api/projects/[projectId]
    getOutline: handler(async (req, ctx: Params<"projectId">) =>
      NextResponse.json(await service.getOutline(await userOf(req), await idFrom(ctx, "projectId"))), read),
    renameProject: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const { title } = await readBody(req, schemas.projectTitle);
      return NextResponse.json(await service.renameProject(userId, await idFrom(ctx, "projectId"), title));
    }),
    deleteProject: handler(async (req, ctx: Params<"projectId">) => {
      await service.deleteProject(await userOf(req), await idFrom(ctx, "projectId"));
      return new NextResponse(null, { status: 204 });
    }),

    // /api/projects/[projectId]/manuscript
    getManuscript: handler(async (req, ctx: Params<"projectId">) =>
      NextResponse.json(await service.getManuscript(await userOf(req), await idFrom(ctx, "projectId"))), read),

    // /api/projects/[projectId]/trash
    listTrash: handler(async (req, ctx: Params<"projectId">) =>
      NextResponse.json(await service.listTrash(await userOf(req), await idFrom(ctx, "projectId"))), read),

    // /api/projects/[projectId]/chapters
    createChapter: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const { title } = await readBody(req, schemas.chapterTitle);
      return NextResponse.json(await service.createChapter(userId, await idFrom(ctx, "projectId"), title), { status: 201 });
    }),

    // /api/chapters/[chapterId]
    renameChapter: handler(async (req, ctx: Params<"chapterId">) => {
      const userId = await userOf(req);
      const { title } = await readBody(req, schemas.chapterTitle);
      return NextResponse.json(await service.renameChapter(userId, await idFrom(ctx, "chapterId"), title));
    }),
    deleteChapter: handler(async (req, ctx: Params<"chapterId">) =>
      NextResponse.json(await service.deleteChapter(await userOf(req), await idFrom(ctx, "chapterId")))),

    // /api/chapters/[chapterId]/restore
    restoreChapter: handler(async (req, ctx: Params<"chapterId">) =>
      NextResponse.json(await service.restoreChapter(await userOf(req), await idFrom(ctx, "chapterId")))),
    moveChapter: handler(async (req, ctx: Params<"chapterId">) => {
      const userId = await userOf(req);
      const target = await readBody(req, schemas.move);
      return NextResponse.json(await service.moveChapter(userId, await idFrom(ctx, "chapterId"), target));
    }),

    // /api/chapters/[chapterId]/scenes
    createScene: handler(async (req, ctx: Params<"chapterId">) => {
      const userId = await userOf(req);
      const { title } = await readBody(req, schemas.sceneCreate);
      return NextResponse.json(await service.createScene(userId, await idFrom(ctx, "chapterId"), title), { status: 201 });
    }),

    // /api/scenes/[sceneId]
    getScene: handler(async (req, ctx: Params<"sceneId">) =>
      NextResponse.json(await service.getScene(await userOf(req), await idFrom(ctx, "sceneId"))), read),
    updateSceneMeta: handler(async (req, ctx: Params<"sceneId">) => {
      const userId = await userOf(req);
      const meta = await readBody(req, schemas.sceneMeta);
      return NextResponse.json(await service.updateSceneMeta(userId, await idFrom(ctx, "sceneId"), meta));
    }),
    deleteScene: handler(async (req, ctx: Params<"sceneId">) =>
      NextResponse.json(await service.deleteScene(await userOf(req), await idFrom(ctx, "sceneId")))),

    // /api/scenes/[sceneId]/restore
    restoreScene: handler(async (req, ctx: Params<"sceneId">) =>
      NextResponse.json(await service.restoreScene(await userOf(req), await idFrom(ctx, "sceneId")))),

    // /api/scenes/[sceneId]/content (autoguardado)
    saveContent: handler(async (req, ctx: Params<"sceneId">) => {
      const userId = await userOf(req);
      const body = await readBody(req, schemas.content, { maxBytes: MAX_SCENE_BYTES });
      return NextResponse.json(await service.saveContent(userId, await idFrom(ctx, "sceneId"), body));
    }),

    // /api/scenes/[sceneId]/move
    moveScene: handler(async (req, ctx: Params<"sceneId">) => {
      const userId = await userOf(req);
      const target = await readBody(req, schemas.move);
      return NextResponse.json(await service.moveScene(userId, await idFrom(ctx, "sceneId"), target));
    }),

    // /api/scenes/[sceneId]/versions
    listVersions: handler(async (req, ctx: Params<"sceneId">) =>
      NextResponse.json({ versions: await service.listVersions(await userOf(req), await idFrom(ctx, "sceneId")) }), read),
    createVersion: handler(async (req, ctx: Params<"sceneId">) =>
      NextResponse.json(await service.createManualVersion(await userOf(req), await idFrom(ctx, "sceneId")), { status: 201 })),

    // /api/scenes/[sceneId]/versions/[versionId]
    getVersion: handler(async (req, ctx: Params<"sceneId" | "versionId">) =>
      NextResponse.json(await service.getVersion(
        await userOf(req), await idFrom(ctx, "sceneId"), await idFrom(ctx, "versionId"),
      )), read),

    // /api/scenes/[sceneId]/versions/[versionId]/restore
    restoreVersion: handler(async (req, ctx: Params<"sceneId" | "versionId">) => {
      const userId = await userOf(req);
      const { baseVersion } = await readBody(req, schemas.restore);
      return NextResponse.json(await service.restoreVersion(
        userId, await idFrom(ctx, "sceneId"), await idFrom(ctx, "versionId"), baseVersion,
      ));
    }),
  };
}

export type ManuscriptHandlers = ReturnType<typeof createManuscriptHandlers>;
