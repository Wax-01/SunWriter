import { describe, expect, it } from "vitest";
import { NO_FAILED_RENAMES, withFailure, withoutFailure, type FailedRename } from "./renames";

const failure = (id: string, title: string): FailedRename => ({ kind: "scene", id, title, message: `falló ${title}` });

describe("títulos que no se pudieron guardar", () => {
  it("conserva los dos cuando fallan dos seguidos", () => {
    const both = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("b", "Dos"));
    expect([...both.values()].map((f) => f.title)).toEqual(["Uno", "Dos"]);
  });

  it("de la misma fila queda solo el último título", () => {
    const again = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("a", "Uno bis"));
    expect([...again.values()].map((f) => f.title)).toEqual(["Uno bis"]);
  });

  it("quitar uno no toca los demás ni el mapa anterior", () => {
    const both = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("b", "Dos"));
    expect([...withoutFailure(both, "a").keys()]).toEqual(["b"]);
    expect(both.size).toBe(2);
    expect(withoutFailure(both, "otra")).toBe(both);
    expect(NO_FAILED_RENAMES.size).toBe(0);
  });
});
