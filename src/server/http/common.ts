// Utilidades HTTP compartidas por todas las APIs: validación con zod, límite de tamaño, CSRF,
// IP del cliente y un envoltorio que traduce errores a respuestas JSON uniformes.
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import type { z } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
    readonly headers?: Record<string, string>,
  ) {
    super(message);
  }
}

/** Formato único de error: { error: { code, message, details? } }. */
export function errorResponse(status: number, code: string, message: string, details?: unknown, headers?: Record<string, string>) {
  return NextResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status, headers });
}

export async function readBody<T extends z.ZodType>(
  req: NextRequest, schema: T, { maxBytes = 64 * 1024 }: { maxBytes?: number } = {},
): Promise<z.infer<T>> {
  const tooLarge = () => new HttpError(413, "payload_too_large", `El cuerpo supera ${Math.round(maxBytes / 1024)} KB.`);
  if (Number(req.headers.get("content-length") ?? 0) > maxBytes) throw tooLarge();
  const text = await req.text();
  if (Buffer.byteLength(text) > maxBytes) throw tooLarge();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new HttpError(400, "invalid_input", "El cuerpo debe ser JSON.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    throw new HttpError(400, "invalid_input", "Datos inválidos.", issues);
  }
  return parsed.data;
}

/**
 * CSRF: toda petición que cambia estado debe venir de nuestro propio origen. Junto con SameSite=Lax
 * (el navegador no manda la cookie en un POST desde otro sitio) cubre también el "login CSRF".
 */
export function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || origin !== req.nextUrl.origin) {
    throw new HttpError(403, "forbidden_origin", "Origen no permitido.");
  }
}

const digest = (value: string) => createHash("sha256").update(value).digest();

/**
 * Rutas que llama un programador (Vercel Schedules) con `Authorization: Bearer <CRON_SECRET>`. Comparación en
 * tiempo constante; se comparan hashes para que tampoco se filtre el largo. Sin secreto configurado, nada pasa.
 */
export function isCronAuthorized(header: string | null, secret: string | null): boolean {
  return secret !== null && header !== null && timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

/**
 * IP del cliente para el límite de intentos. Solo se confía en las cabeceras del proxy cuando la app
 * corre detrás de uno que las fija (Vercel); fuera de él, cualquiera podría inventarlas.
 */
export function clientIp(req: NextRequest, trustProxyHeaders: boolean): string {
  if (!trustProxyHeaders) return "local";
  return (
    req.headers.get("x-real-ip")?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

/** Traduce un error del dominio a respuesta; null si no lo reconoce. */
export type ErrorMapper = (err: unknown, req: NextRequest) => NextResponse | null;

export function createHandlerFactory(mapError: ErrorMapper, label: string) {
  return function handler<C = unknown>(
    fn: (req: NextRequest, ctx: C) => Promise<NextResponse>,
    { mutates = true }: { mutates?: boolean } = {},
  ) {
    // ctx: el contexto de la ruta de Next ({ params }); las rutas sin parámetros no lo usan.
    return async (req: NextRequest, ctx: C = undefined as C): Promise<NextResponse> => {
      const res = await run(req, ctx);
      // Respuestas con datos privados: ningún proxy ni CDN debe guardarlas.
      res.headers.set("Cache-Control", "no-store");
      return res;
    };

    async function run(req: NextRequest, ctx: C): Promise<NextResponse> {
      try {
        if (mutates) assertSameOrigin(req);
        return await fn(req, ctx);
      } catch (err) {
        if (err instanceof HttpError) return errorResponse(err.status, err.code, err.message, err.details, err.headers);
        const mapped = mapError(err, req);
        if (mapped) return mapped;
        console.error(`[${label}] error inesperado`, err);
        return errorResponse(500, "internal", "Error interno.");
      }
    }
  };
}
