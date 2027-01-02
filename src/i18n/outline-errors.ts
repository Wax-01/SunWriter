// Traduce por `code` los errores de la escaleta. Lo demás (sesión, red, fallo del servidor) usa los textos comunes.
import { translateApiError, type ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";

export function translateOutlineError(errors: Dictionary["errors"], err: ApiError): string {
  if (Object.hasOwn(errors.outline, err.code)) return errors.outline[err.code as keyof Dictionary["errors"]["outline"]];
  return translateApiError(errors, { ...err, details: undefined }).message;
}
