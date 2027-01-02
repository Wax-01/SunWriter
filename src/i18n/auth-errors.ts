// Traduce los errores de /api/auth/* con el diccionario del idioma activo.
// `message` del backend viene solo en español: se usa únicamente como último respaldo.
import type { Dictionary } from "./dictionaries/es";
import { fill, formatWait } from "./format";

export type AuthField = "name" | "email" | "password";
const authFields: readonly string[] = ["name", "email", "password"];
export const isAuthField = (v: string): v is AuthField => authFields.includes(v);

/** Forma de un error de la API una vez leído por el cliente (ver src/lib/auth/client.ts). */
export type ApiError = {
  status: number;
  code: string;
  message?: string;
  details?: { field: string; message: string }[];
  retryAfterSeconds?: number;
  /** Intentos de segundo factor que quedan. */
  attemptsLeft?: number;
  /** Qué límite se superaría (`limit_reached`): "groups", "types" o "fields". */
  limit?: string;
  /** En `column_not_empty`: cuántos capítulos perderían contenido, en total y por columna. */
  usage?: { chapters: number; columns: { key: string; chapters: number }[] };
};

export type TranslatedError = {
  /** Texto del resumen del formulario. */
  message: string;
  /** Errores por campo, ya traducidos. */
  fieldErrors: Partial<Record<AuthField, string>>;
};

export function translateApiError(errors: Dictionary["errors"], err: ApiError): TranslatedError {
  const fieldErrors: Partial<Record<AuthField, string>> = {};

  if (err.code === "invalid_input" && err.details?.length) {
    for (const d of err.details) {
      if (isAuthField(d.field)) fieldErrors[d.field] ??= errors.field[d.field];
    }
    // Si algún campo no es de los nuestros, el resumen usa el texto del servidor como respaldo.
    const unknown = err.details.find((d) => !isAuthField(d.field));
    if (unknown && Object.keys(fieldErrors).length === 0) {
      return { message: unknown.message || errors.api.invalid_input, fieldErrors };
    }
    return { message: errors.api.invalid_input, fieldErrors };
  }

  if (err.code === "rate_limited") {
    const message =
      err.retryAfterSeconds !== undefined
        ? fill(errors.api.rate_limited, { wait: formatWait(err.retryAfterSeconds, errors.time) })
        : errors.api.rate_limited_unknown;
    return { message, fieldErrors };
  }

  if (Object.hasOwn(errors.api, err.code)) {
    const message = errors.api[err.code as keyof Dictionary["errors"]["api"]];
    if (err.attemptsLeft === undefined) return { message, fieldErrors };
    const left = err.attemptsLeft === 1 ? errors.attempts.one : fill(errors.attempts.other, { n: err.attemptsLeft });
    return { message: `${message} ${left}`, fieldErrors };
  }
  return { message: err.message || errors.api.unknown, fieldErrors };
}
