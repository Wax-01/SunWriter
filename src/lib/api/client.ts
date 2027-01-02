// `fetch` común de las llamadas del navegador a la API. Un `fetch` desde el mismo origen cumple `assertSameOrigin`.
import type { ApiError } from "@/i18n/auth-errors";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

/** Límite de una petición: pasado este tiempo cuenta como fallo de red. */
export const REQUEST_TIMEOUT = 30_000;

/**
 * true si el fallo no dice si el servidor llegó a hacer el cambio: sin respuesta, un 5xx o una respuesta correcta
 * que no se pudo leer. Un 4xx sí lo dice: no lo hizo.
 */
export const outcomeUnknown = (error: ApiError) => error.status < 300 || error.status >= 500;

/** `Retry-After` en segundos. Si falta o no es un número, undefined. */
export function parseRetryAfter(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : undefined;
}

/** En el segundo paso del ingreso, `details` es un objeto con los intentos que quedan. */
function readAttemptsLeft(details: unknown): number | undefined {
  const value = (details as { attemptsLeft?: unknown } | null | undefined)?.attemptsLeft;
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

/** En `limit_reached`, `details` es un objeto con el límite superado. */
function readLimit(details: unknown): string | undefined {
  const value = (details as { limit?: unknown } | null | undefined)?.limit;
  return typeof value === "string" ? value : undefined;
}

/** En `column_not_empty`, `details` dice a cuántos capítulos afecta quitar esas columnas. */
function readUsage(details: unknown): ApiError["usage"] {
  const value = details as NonNullable<ApiError["usage"]> | null | undefined;
  return typeof value?.chapters === "number" && Array.isArray(value.columns) ? value : undefined;
}

/** Lee `{ error: { code, message, details? } }`. Si la respuesta no tiene esa forma, el código es `unknown`. */
export async function readApiError(res: Response): Promise<ApiError> {
  const base: ApiError = { status: res.status, code: "unknown", retryAfterSeconds: parseRetryAfter(res.headers.get("Retry-After")) };
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return base;
  }
  const error = (body as { error?: unknown } | null)?.error;
  if (typeof error !== "object" || error === null) return base;
  const { code, message, details } = error as Record<string, unknown>;
  return {
    ...base,
    code: typeof code === "string" ? code : "unknown",
    message: typeof message === "string" ? message : undefined,
    details: Array.isArray(details)
      ? details.flatMap((d) => {
          const { field, message: m } = (d ?? {}) as Record<string, unknown>;
          return typeof field === "string" ? [{ field, message: typeof m === "string" ? m : "" }] : [];
        })
      : undefined,
    attemptsLeft: readAttemptsLeft(details),
    limit: readLimit(details),
    usage: readUsage(details),
  };
}

/**
 * Nunca lanza: un fallo de red es `{code: "network", status: 0}`. Sin `body` no se envía cuerpo. `signal` cancela
 * desde fuera, además del límite de tiempo; una petición cancelada también se devuelve como fallo de red.
 */
export async function apiRequest<T>(method: HttpMethod, path: string, body?: unknown, signal?: AbortSignal): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT)]) : AbortSignal.timeout(REQUEST_TIMEOUT),
    });
  } catch {
    return { ok: false, error: { status: 0, code: "network" } };
  }
  if (!res.ok) return { ok: false, error: await readApiError(res) };
  if (res.status === 204) return { ok: true, data: undefined as T };
  try {
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, error: { status: res.status, code: "unknown" } };
  }
}

/** La descarga de un archivo admite más que una petición corriente: con una conexión lenta tarda. */
export const DOWNLOAD_TIMEOUT = 5 * 60_000;

/** El nombre de `Content-Disposition`: manda `filename*` (con acentos) sobre `filename`. null si no viene. */
export function fileNameFrom(disposition: string | null): string | null {
  const encoded = disposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return decodeURIComponent(encoded.trim());
    } catch {
      // mal codificado: se usa el nombre simple
    }
  }
  return disposition?.match(/filename="([^"]*)"/i)?.[1] || null;
}

export type Download = { blob: Blob; fileName: string | null };

/** Pide un archivo. Como `apiRequest`, nunca lanza y entrega los errores con la misma forma. */
export async function apiDownload(path: string): Promise<ApiResult<Download>> {
  let res: Response;
  try {
    res = await fetch(path, { signal: AbortSignal.timeout(DOWNLOAD_TIMEOUT) });
  } catch {
    return { ok: false, error: { status: 0, code: "network" } };
  }
  if (!res.ok) return { ok: false, error: await readApiError(res) };
  try {
    // El cuerpo todavía puede cortarse a mitad: es un fallo de red.
    return { ok: true, data: { blob: await res.blob(), fileName: fileNameFrom(res.headers.get("Content-Disposition")) } };
  } catch {
    return { ok: false, error: { status: 0, code: "network" } };
  }
}
