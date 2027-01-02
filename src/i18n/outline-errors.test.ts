import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { translateOutlineError } from "./outline-errors";

describe.each([
  ["es", es],
  ["en", en],
])("translateOutlineError (%s)", (_name, dict) => {
  const say = (code: string) => translateOutlineError(dict.errors, { status: 400, code, message: "RESPALDO" });

  it("tiene texto para cada código de la escaleta", () => {
    for (const code of ["not_found", "version_conflict", "invalid_input", "invalid_entity", "unknown_column", "column_not_empty", "payload_too_large"] as const) {
      expect(say(code), code).toBe(dict.errors.outline[code]);
    }
  });

  it("los comunes usan los textos generales", () => {
    for (const code of ["unauthenticated", "network", "internal", "forbidden_origin"] as const) {
      expect(say(code), code).toBe(dict.errors.api[code]);
    }
  });
});
