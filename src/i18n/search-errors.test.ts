import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { translateSearchError } from "./search-errors";

describe.each([
  ["es", es, "2 minutos"],
  ["en", en, "2 minutes"],
])("translateSearchError (%s)", (_lang, dict, wait) => {
  const say = (code: string, retryAfterSeconds?: number) =>
    translateSearchError(dict.errors, { status: 400, code, message: "RESPALDO", retryAfterSeconds });

  it("tiene texto propio para cada código de la búsqueda", () => {
    for (const code of ["search_query_too_short", "search_query_too_long", "invalid_input", "search_timeout", "not_found"] as const) {
      expect(say(code), code).toBe(dict.errors.search[code]);
    }
  });

  it("el límite dice cuánto esperar, y sin Retry-After no lo inventa", () => {
    expect(say("rate_limited", 90)).toBe(dict.errors.search.rate_limited.replace("{wait}", wait));
    expect(say("rate_limited")).toBe(dict.errors.search.rate_limited_unknown);
  });

  it("sin conexión y sin sesión usan los textos generales; lo desconocido, el genérico", () => {
    expect(say("network")).toBe(dict.errors.api.network);
    expect(say("unauthenticated")).toBe(dict.errors.api.unauthenticated);
    expect(say("algo_nuevo")).toBe(dict.errors.api.unknown);
  });
});
