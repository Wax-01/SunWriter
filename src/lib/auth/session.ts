// Capa de acceso a la sesión para las páginas (servidor). Es la comprobación real; el proxy solo mira
// si existe la cookie. Hay que llamarla dentro de <Suspense>: leer cookies() es un dato de la petición.
import "server-only";
import { cookies } from "next/headers";
import { sessionCookieName } from "@/server/auth/http";
import { authService } from "@/server/auth/routes";
import { getEnv } from "@/server/env";
import type { CurrentSession } from "@/server/auth/service";

export async function getCurrentSession(): Promise<CurrentSession | null> {
  const token = (await cookies()).get(sessionCookieName(getEnv().secureCookies))?.value;
  return authService().getSession(token);
}
