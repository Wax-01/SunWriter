// Llamadas del navegador a /api/auth/*.
import { apiRequest } from "../api/client";
import type { Locale } from "@/i18n/config";
import type { SecondFactorMethod } from "./login-flow";

export { parseRetryAfter, readApiError, type ApiResult } from "../api/client";

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  createdAt: string;
  /** Con fecha, es una cuenta de demo. */
  demoExpiresAt: string | null;
};
export type MfaStatus = "NOT_ENROLLED" | "PENDING_VERIFICATION" | "ACTIVE";
export type MfaState = { status: MfaStatus; backupCodesLeft: number };
export type RegisterResponse = { user: AuthUser; stage: "full" | "mfa_pending" };
export type LoginResponse = { stage: "full"; user: AuthUser } | { stage: "mfa_pending" };
export type MeResponse = { stage: "full"; user: AuthUser; mfa: MfaState } | { stage: "mfa_pending" };

const post = <T>(path: string, body?: unknown) => apiRequest<T>("POST", path, body);

export const registerRequest = (input: { name: string; email: string; password: string }) =>
  post<RegisterResponse>("/api/auth/register", input);

export const loginRequest = (input: { email: string; password: string }) =>
  post<LoginResponse>("/api/auth/login", input);

export const logoutRequest = () => post<{ ok: true }>("/api/auth/logout");

export const demoRequest = (locale: Locale) => post<{ user: AuthUser; stage: "full" }>("/api/auth/demo", { locale });

export const meRequest = () => apiRequest<MeResponse>("GET", "/api/auth/me");

export const verifyRequest = (method: SecondFactorMethod, code: string) =>
  post<{ stage: "full" }>("/api/auth/2fa/verify", { method, code });

export const enrollRequest = () => post<{ secret: string; otpauthUri: string }>("/api/auth/2fa/enroll");

export const activateRequest = (code: string) => post<{ backupCodes: string[] }>("/api/auth/2fa/activate", { code });

export const disableRequest = (password: string) => post<{ ok: true }>("/api/auth/2fa/disable", { password });
