// Traduce por `code` los errores del manuscrito, la papelera y las preferencias. Lo que no es propio del
// manuscrito (sesión, red, fallo del servidor) usa los textos comunes (ver auth-errors.ts).
import { translateApiError, type ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";

export function translateManuscriptError(errors: Dictionary["errors"], err: ApiError): string {
  if (Object.hasOwn(errors.manuscript, err.code)) return errors.manuscript[err.code as keyof Dictionary["errors"]["manuscript"]];
  return translateApiError(errors, { ...err, details: undefined }).message;
}
