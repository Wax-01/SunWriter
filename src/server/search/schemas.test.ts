import { describe, expect, it } from "vitest";
import { encodeCursor, PAGE_DEFAULT, PAGE_MAX, searchParamsSchema } from "./schemas";

const parse = (params: Record<string, string>) => searchParamsSchema.safeParse(params);
const codeOf = (params: Record<string, string>) => {
  const res = parse(params);
  return res.success ? null : `${String(res.error.issues[0].path[0])}:${res.error.issues[0].message}`;
};

describe("parámetros de la búsqueda", () => {
  it("la consulta admite de 2 a 100 caracteres, ya sin espacios de más", () => {
    for (const q of [undefined, "", "   ", "a", " a ", "🌅"]) {
      expect(codeOf(q === undefined ? {} : { q })).toBe("q:search_query_too_short");
    }
    expect(parse({ q: "ab" }).success).toBe(true);
    expect(parse({ q: "  el   faro " }).data).toEqual({ q: "el faro", limit: PAGE_DEFAULT });
    expect(parse({ q: "🌅".repeat(100) }).success).toBe(true);
    expect(codeOf({ q: "a".repeat(101) })).toBe("q:search_query_too_long");
  });

  it("rechaza el carácter nulo", () => {
    expect(codeOf({ q: "a\0b" })).toBe("q:invalid_input");
  });

  it("limit: de 1 a 50", () => {
    expect(parse({ q: "ab", limit: "1" }).data?.limit).toBe(1);
    expect(parse({ q: "ab", limit: String(PAGE_MAX) }).data?.limit).toBe(PAGE_MAX);
    for (const limit of ["0", "51", "-1", "1.5", "abc", ""]) {
      expect(codeOf({ q: "ab", limit })?.startsWith("limit:")).toBe(true);
    }
  });

  it("cursor: lo que emitió el servidor vuelve igual; cualquier otra cosa se rechaza", () => {
    const cursor = ["", "11111111-1111-4111-8111-111111111111", "a0", "a1"] as const;
    expect(parse({ q: "ab", cursor: encodeCursor([...cursor]) }).data?.cursor).toEqual([...cursor]);
    const bad = [
      "no es base64 json", Buffer.from("[1,2]").toString("base64url"),
      encodeCursor(["", "no-uuid", "a0", "a1"]), encodeCursor(["", cursor[1], "a\0", "a1"]),
    ];
    for (const value of bad) expect(codeOf({ q: "ab", cursor: value })?.startsWith("cursor:")).toBe(true);
  });
});
