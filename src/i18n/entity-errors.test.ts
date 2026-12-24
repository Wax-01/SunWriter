import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { translateEntityError } from "./entity-errors";

describe.each([
  ["es", es],
  ["en", en],
])("translateEntityError (%s)", (_name, dict) => {
  const say = (code: string) => translateEntityError(dict.errors, { status: 400, code, message: "RESPALDO" });

  it("tiene texto para los códigos de las fichas", () => {
    for (const code of ["not_found", "invalid_input"] as const) expect(say(code), code).toBe(dict.errors.entities[code]);
  });

  it("los comunes usan los textos generales", () => {
    for (const code of ["unauthenticated", "network", "internal"] as const) expect(say(code), code).toBe(dict.errors.api[code]);
  });
});
