// Traduce por `code` los errores de las fichas. Lo demás (sesión, red, fallo del servidor) usa los textos comunes.
import { translateApiError, type ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";

export function translateEntityError(errors: Dictionary["errors"], err: ApiError): string {
  if (Object.hasOwn(errors.entities, err.code)) return errors.entities[err.code as keyof Dictionary["errors"]["entities"]];
  return translateApiError(errors, { ...err, details: undefined }).message;
}
