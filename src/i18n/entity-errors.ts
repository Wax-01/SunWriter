// Traduce por `code` los errores de las fichas y plantillas. Lo demás (sesión, red, límite de peticiones, fallo del
// servidor) usa los textos comunes.
import { translateApiError, type ApiError } from "./auth-errors";
import type { Dictionary } from "./dictionaries/es";

export function translateEntityError(errors: Dictionary["errors"], err: ApiError): string {
  // El texto propio de `invalid_input` habla del nombre: con otros campos marcados, el general.
  if (err.code === "invalid_input" && err.details?.some((d) => d.field !== "name")) return errors.api.invalid_input;
  if (err.code === "limit_reached" && err.limit && Object.hasOwn(errors.entities, `limit_${err.limit}`)) {
    return errors.entities[`limit_${err.limit}` as keyof Dictionary["errors"]["entities"]];
  }
  if (Object.hasOwn(errors.entities, err.code)) return errors.entities[err.code as keyof Dictionary["errors"]["entities"]];
  return translateApiError(errors, { ...err, details: undefined }).message;
}

/**
 * Errores junto a cada campo, por su identificador (`extra.f_…` se apunta a la key). El `message` del servidor viene
 * solo en español y no se enseña.
 */
export function entityFieldErrors(errors: Dictionary["errors"], err: ApiError): Record<string, string> {
  if (err.code !== "invalid_input") return {};
  return Object.fromEntries(
    (err.details ?? [])
      .filter((d) => d.field !== "" && d.field !== "baseVersion" && d.field !== "extra")
      .map((d) => {
        const id = d.field.replace(/^extra\./, "");
        return [id, id === "name" ? errors.entityFields.name : errors.entityFields.other];
      }),
  );
}
