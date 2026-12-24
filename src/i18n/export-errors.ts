// Traduce por `code` los errores de la exportación: los de un trabajo fallido, los de la descarga y el tope diario.
// Lo común (sesión, red, fallo del servidor) usa los textos generales.
import type { ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";
import { fill, formatDayTime } from "./format";
import { translateManuscriptError } from "./manuscript-errors";

/** `now` es cuando llegó el error: `Retry-After` cuenta desde ahí. */
export function translateExportError(errors: Dictionary["errors"], error: Partial<ApiError> & { code: string }, lang: string, now: Date = new Date()): string {
  const { code, retryAfterSeconds } = error;
  if (code === "rate_limited") {
    // La espera puede ser de casi un día: se dice la hora, no los minutos.
    if (retryAfterSeconds === undefined) return errors.export.rate_limited_unknown;
    const when = new Date(now.getTime() + retryAfterSeconds * 1000);
    // Hacia arriba al minuto: la hora que se enseña no puede ser antes de tiempo.
    const rounded = new Date(Math.ceil(when.getTime() / 60_000) * 60_000);
    return fill(errors.export.rate_limited, { when: formatDayTime(rounded, lang, now) });
  }
  if (Object.hasOwn(errors.export, code)) return errors.export[code as keyof Dictionary["errors"]["export"]];
  // `message` viene solo en español: aquí no se usa como respaldo.
  return translateManuscriptError(errors, { status: error.status ?? 0, code });
}
