import { describe, expect, it } from "vitest";
import * as server from "../../server/search/schemas";
import { QUERY_MAX, QUERY_MIN, readQuery } from "./query";

describe("readQuery", () => {
  it("usa los mismos topes que el servidor", () => {
    expect([QUERY_MIN, QUERY_MAX]).toEqual([server.QUERY_MIN, server.QUERY_MAX]);
  });

  it("cuenta por caracteres en los dos límites", () => {
    expect(readQuery("a").problem).toBe("too_short");
    expect(readQuery("🌅").problem).toBe("too_short");
    expect(readQuery("ab").problem).toBeNull();
    expect(readQuery("🌅".repeat(100)).problem).toBeNull();
    expect(readQuery("a".repeat(101)).problem).toBe("too_long");
  });

  it("junta los espacios y quita los de los extremos", () => {
    expect(readQuery("  el \n\t faro  ")).toEqual({ text: "el faro", problem: null });
    expect(readQuery("  a   ")).toEqual({ text: "a", problem: "too_short" });
    expect(readQuery("   ").problem).toBe("too_short");
  });
});
