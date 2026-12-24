// La sesión dejó de valer mientras se usaba la página de cuenta: se vuelve al ingreso, recordando dónde se estaba.
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import { loginPath } from "@/lib/auth/next-path";

/** Por `code` y no por el estado: una contraseña incorrecta también es un 401. */
const LOST = ["unauthenticated", "demo_expired", "mfa_required"];

/** true si la sesión se perdió; en ese caso ya se está saliendo de la página. */
export function leftIfSessionLost(error: ApiError, lang: Locale): boolean {
  if (!LOST.includes(error.code)) return false;
  window.location.assign(loginPath(lang, `/${lang}/account`));
  return true;
}
