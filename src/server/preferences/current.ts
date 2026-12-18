// Preferencias de la cuenta que mira la petición actual, para usarlas en un layout o una página de servidor
// (sin pasar por HTTP): así el tema llega ya resuelto en el primer HTML, sin parpadeo.
import "server-only";
import { cookies } from "next/headers";
import { sessionCookieName } from "../auth/http";
import { authService } from "../auth/routes";
import { getEnv } from "../env";
import { preferencesForToken } from "./session";
import { preferencesService } from "./routes";
import type { Preferences } from "./schemas";

/** Lee la cookie de sesión de la petición. Sin sesión completa devuelve los valores por defecto. */
export async function getCurrentPreferences(): Promise<Preferences> {
  const token = (await cookies()).get(sessionCookieName(getEnv().secureCookies))?.value;
  return preferencesForToken(token, { auth: authService(), preferences: preferencesService() });
}
