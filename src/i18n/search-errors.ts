// Traduce por `code` los errores de la búsqueda. Lo común (sesión, red, fallo del servidor) usa los textos generales.
import type { ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";
import { fill, formatWait } from "./format";
import { translateManuscriptError } from "./manuscript-errors";

export function translateSearchError(errors: Dictionary["errors"], error: ApiError): string {
  const { code, retryAfterSeconds } = error;
  if (code === "rate_limited") {
    return retryAfterSeconds === undefined
      ? errors.search.rate_limited_unknown
      : fill(errors.search.rate_limited, { wait: formatWait(retryAfterSeconds, errors.time) });
  }
  if (Object.hasOwn(errors.search, code)) return errors.search[code as keyof Dictionary["errors"]["search"]];
  // `message` viene solo en español: aquí no se usa como respaldo.
  return translateManuscriptError(errors, { status: error.status, code });
}
