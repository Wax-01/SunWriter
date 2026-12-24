// Capa HTTP de la exportación. Las rutas de la persona exigen sesión completa; la de la cola la llama un
// programador (Vercel Schedules) y la protege CRON_SECRET, como el mantenimiento.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, errorResponse, HttpError, isCronAuthorized, readBody } from "../http/common";
import { contentDisposition } from "./filename";
import { CONTENT_TYPES } from "./format";
import type { ExportProcessor } from "./processor";
import { createExportSchema } from "./schemas";
import { ExportError, type ExportErrorCode, type ExportService } from "./service";

const STATUS: Record<ExportErrorCode, number> = {
  not_found: 404, rate_limited: 429, export_not_ready: 409, export_failed: 409, export_expired: 410,
};

type Params<K extends string> = { params: Promise<Record<K, string>> };

/** Un id que no es UUID no puede existir: 404 directo, sin consultar la BD. */
async function idFrom<K extends string>(ctx: Params<K>, key: K): Promise<string> {
  const value = (await ctx.params)[key];
  if (!z.uuid().safeParse(value).success) throw new HttpError(404, "not_found", "No encontrado.");
  return value;
}

export function createExportHandlers(deps: {
  service: ExportService;
  processor: ExportProcessor;
  requireSession: (req: NextRequest) => Promise<CurrentSession>;
  /** Ejecuta la tarea después de responder (after() de Next). */
  schedule: (task: () => Promise<unknown>) => void;
  cronSecret: () => string | null;
}) {
  const { service, processor, requireSession, schedule, cronSecret } = deps;
  const handler = createHandlerFactory((err) => {
    if (!(err instanceof ExportError)) return null;
    const headers = err.retryAfterSeconds ? { "Retry-After": String(err.retryAfterSeconds) } : undefined;
    return errorResponse(STATUS[err.code], err.code, err.message, undefined, headers);
  }, "exports");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;
  const read = { mutates: false };

  return {
    // /api/projects/[projectId]/exports
    create: handler(async (req, ctx: Params<"projectId">) => {
      const userId = await userOf(req);
      const options = await readBody(req, createExportSchema);
      const job = await service.enqueue(userId, await idFrom(ctx, "projectId"), options);
      // También si se reutiliza: empuja uno que esperaba reintento. Si otro lo tiene, no hace nada.
      schedule(() => processor.processJob(job.id, userId).catch((err: unknown) => {
        console.error(`[exports] no se pudo procesar el trabajo ${job.id}; lo tomará el rescate`, (err as Error)?.name);
      }));
      return NextResponse.json(job, { status: 202 });
    }),
    list: handler(async (req, ctx: Params<"projectId">) =>
      NextResponse.json({ exports: await service.list(await userOf(req), await idFrom(ctx, "projectId")) }), read),

    // /api/exports/[exportId]
    get: handler(async (req, ctx: Params<"exportId">) =>
      NextResponse.json(await service.get(await userOf(req), await idFrom(ctx, "exportId"))), read),

    // /api/exports/[exportId]/file
    download: handler(async (req, ctx: Params<"exportId">) => {
      const { file, format, locale, title } = await service.download(await userOf(req), await idFrom(ctx, "exportId"));
      return new NextResponse(new Uint8Array(file), {
        headers: {
          "Content-Type": CONTENT_TYPES[format],
          "Content-Disposition": contentDisposition(title, format, locale),
          "Content-Length": String(file.length),
          "X-Content-Type-Options": "nosniff",
        },
      });
    }, read),

    // /api/jobs/process
    process: handler(async (req) => {
      const secret = cronSecret();
      if (secret === null) console.error("[exports] CRON_SECRET falta o tiene menos de 32 caracteres");
      if (!isCronAuthorized(req.headers.get("authorization"), secret)) {
        return errorResponse(401, "unauthenticated", "No autorizado.");
      }
      const summary = await processor.processQueue();
      return NextResponse.json(summary, { status: summary.errors > 0 ? 500 : 200 });
    }, read),
  };
}

export type ExportHandlers = ReturnType<typeof createExportHandlers>;
