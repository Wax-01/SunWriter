import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { translateManuscriptError } from "./manuscript-errors";

describe.each([
  ["es", es],
  ["en", en],
])("translateManuscriptError (%s)", (_name, dict) => {
  const say = (code: string) => translateManuscriptError(dict.errors, { status: 400, code, message: "RESPALDO" });

  it("tiene texto para cada código del manuscrito", () => {
    for (const code of ["version_conflict", "stale_move", "invalid_move", "chapter_deleted", "invalid_document", "payload_too_large", "not_found", "invalid_input"] as const) {
      expect(say(code), code).toBe(dict.errors.manuscript[code]);
    }
  });

  it("los comunes usan los textos generales", () => {
    for (const code of ["unauthenticated", "network", "internal", "forbidden_origin"] as const) {
      expect(say(code), code).toBe(dict.errors.api[code]);
    }
  });
});
