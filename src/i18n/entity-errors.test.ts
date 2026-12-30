import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { entityFieldErrors, translateEntityError } from "./entity-errors";

describe.each([
  ["es", es],
  ["en", en],
])("translateEntityError (%s)", (_name, dict) => {
  const say = (code: string) => translateEntityError(dict.errors, { status: 400, code, message: "RESPALDO" });

  it("tiene texto para los códigos de las fichas", () => {
    for (const code of [
      "not_found", "invalid_input", "version_conflict", "invalid_extra", "invalid_template", "payload_too_large", "search_timeout",
      "duplicate_name", "limit_reached", "last_group", "group_not_empty", "stale_move", "invalid_move",
    ] as const) expect(say(code), code).toBe(dict.errors.entities[code]);
  });

  it("dice qué límite se superaría", () => {
    for (const limit of ["groups", "types", "fields"] as const) {
      const message = translateEntityError(dict.errors, { status: 409, code: "limit_reached", limit });
      expect(message).toBe(dict.errors.entities[`limit_${limit}`]);
    }
  });

  it("los comunes usan los textos generales", () => {
    for (const code of ["unauthenticated", "network", "internal"] as const) expect(say(code), code).toBe(dict.errors.api[code]);
  });

  it("el límite de peticiones dice cuánto esperar", () => {
    const message = translateEntityError(dict.errors, { status: 429, code: "rate_limited", retryAfterSeconds: 45 });
    expect(message).toContain("45");
  });

  it("los errores de campo van a su campo, sin el texto en español del servidor", () => {
    const err = {
      status: 400, code: "invalid_input",
      details: [{ field: "name", message: "SERVIDOR" }, { field: "extra.f_abc", message: "SERVIDOR" }, { field: "age", message: "SERVIDOR" }],
    };
    expect(entityFieldErrors(dict.errors, err)).toEqual({
      name: dict.errors.entityFields.name, f_abc: dict.errors.entityFields.other, age: dict.errors.entityFields.other,
    });
    expect(translateEntityError(dict.errors, err)).toBe(dict.errors.api.invalid_input);
  });
});
