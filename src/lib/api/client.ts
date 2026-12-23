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
  };
}

/** Nunca lanza: un fallo de red es `{code: "network", status: 0}`. Sin `body` no se envía cuerpo. */
export async function apiRequest<T>(method: HttpMethod, path: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT),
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
