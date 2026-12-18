// Llamadas del navegador a /api/auth/*. Un `fetch` desde el mismo origen cumple `assertSameOrigin`.
import type { ApiError } from "@/i18n/auth-errors";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export type AuthUser = { id: string; email: string; name: string; createdAt: string };
export type RegisterResponse = { user: AuthUser; stage: "full" | "mfa_pending" };
export type LoginResponse = { stage: "full"; user: AuthUser } | { stage: "mfa_pending" };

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

async function post<T>(path: string, body?: unknown): Promise<ApiResult<T>> {
  let res: Response;
  try {
    res = await fetch(path, {
      method: "POST",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    return { ok: false, error: { status: 0, code: "network" } };
  }
  if (!res.ok) return { ok: false, error: await readApiError(res) };
  try {
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, error: { status: res.status, code: "unknown" } };
  }
}

export const registerRequest = (input: { name: string; email: string; password: string }) =>
  post<RegisterResponse>("/api/auth/register", input);

export const loginRequest = (input: { email: string; password: string }) =>
  post<LoginResponse>("/api/auth/login", input);

export const logoutRequest = () => post<{ ok: true }>("/api/auth/logout");
