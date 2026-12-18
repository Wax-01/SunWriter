// Preferencias de la sesión de un token, sin HTTP ni contexto de Next (por eso se puede probar sola).
// La usa current.ts, que sí lee la cookie.
import type { CurrentSession } from "../auth/service";
import { DEFAULT_PREFERENCES, type Preferences } from "./schemas";
import type { PreferencesService } from "./service";

/**
 * Preferencias de la cuenta del token; si no hay sesión completa (sin token, token inválido o vencido, o
 * sesión a medias por el segundo factor), los valores por defecto: una página pública también necesita tema.
 */
export async function preferencesForToken(
  token: string | undefined,
  deps: { auth: { getSession(token: string | undefined): Promise<CurrentSession | null> }; preferences: PreferencesService },
): Promise<Preferences> {
  const session = await deps.auth.getSession(token);
  if (!session || session.stage !== "full") return { ...DEFAULT_PREFERENCES };
  return deps.preferences.getPreferences(session.user.id);
}
