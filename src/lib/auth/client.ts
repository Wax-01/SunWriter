// Llamadas del navegador a /api/auth/*.
import { apiRequest } from "../api/client";

export { parseRetryAfter, readApiError, type ApiResult } from "../api/client";

export type AuthUser = { id: string; email: string; name: string; createdAt: string };
export type RegisterResponse = { user: AuthUser; stage: "full" | "mfa_pending" };
export type LoginResponse = { stage: "full"; user: AuthUser } | { stage: "mfa_pending" };

const post = <T>(path: string, body?: unknown) => apiRequest<T>("POST", path, body);

export const registerRequest = (input: { name: string; email: string; password: string }) =>
  post<RegisterResponse>("/api/auth/register", input);

export const loginRequest = (input: { email: string; password: string }) =>
  post<LoginResponse>("/api/auth/login", input);

export const logoutRequest = () => post<{ ok: true }>("/api/auth/logout");
