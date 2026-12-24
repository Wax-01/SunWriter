// Capa de acceso a la sesión para las páginas (servidor). Es la comprobación real; el proxy solo mira
// si existe la cookie. Hay que llamarla dentro de <Suspense>: leer cookies() es un dato de la petición.
import "server-only";
import { cookies } from "next/headers";
import { sessionCookieName } from "@/server/auth/http";
import { authService } from "@/server/auth/routes";
import { getEnv } from "@/server/env";
import type { CurrentSession } from "@/server/auth/service";
import { isDemoToken } from "@/server/auth/session-token";

const sessionToken = async () => (await cookies()).get(sessionCookieName(getEnv().secureCookies))?.value;

export async function getCurrentSession(): Promise<CurrentSession | null> {
  // La cookie se lee antes de llamar a authService(): al prerenderizar, cookies() suspende y así no se
  // lee el entorno, que durante el build puede no existir (CI).
  const token = await sessionToken();
  return authService().getSession(token);
}

/** Como `getCurrentSession`, distinguiendo «no hay sesión» de «la demo venció». */
export async function getSessionState(): Promise<{ session: CurrentSession | null; demoExpired: boolean }> {
  const token = await sessionToken();
  const session = await authService().getSession(token);
  return { session, demoExpired: !session && isDemoToken(token) };
}
