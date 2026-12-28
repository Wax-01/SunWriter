import { describe, expect, it } from "vitest";
import { siteUrl } from "./site-url";

describe("dirección pública", () => {
  it("sin valor no hay dirección", () => {
    expect(siteUrl("")).toBeUndefined();
    expect(siteUrl("   ")).toBeUndefined();
  });

  it("acepta una dirección http o https", () => {
    expect(siteUrl("https://ejemplo.test")?.href).toBe("https://ejemplo.test/");
    expect(siteUrl(" http://localhost:3019 ")?.origin).toBe("http://localhost:3019");
  });

  it("descarta lo que no es una dirección web", () => {
    for (const value of ["ejemplo.test", "/ruta", "ftp://ejemplo.test", "javascript:alert(1)"]) {
      expect(siteUrl(value), value).toBeUndefined();
    }
  });
});
