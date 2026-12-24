import { describe, expect, it } from "vitest";
import { afterLoginPath, isProtected, loginPath, safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("acepta las rutas propias que exigen sesión, con sus parámetros", () => {
    for (const path of [
      "/es/projects", "/en/projects/0b7e/entities/new", "/es/projects/0b7e?scene=1a2b",
      "/en/templates/place", "/es/account",
    ]) {
      expect(safeNextPath(path), path).toBe(path);
    }
  });

  it.each([
    "//sitio.com", "//sitio.com/es/projects", "/\\sitio.com", "\\\\sitio.com", "/es\\projects",
    "https://sitio.com/es/projects", "http:/es/projects", "javascript:alert(1)", "data:text/html,x",
    "es/projects", " /es/projects", "/es/projects\n", "/\t/sitio.com",
    "/es/projects/../login", "/es/projects/%2e%2e/login", "/es/projects%2f..", "/es//projects",
    "/projects", "/fr/projects", "/es", "/es/login", "/es/register", "/es/projectsx", "/api/auth/me", "",
  ])("rechaza %j", (path) => expect(safeNextPath(path)).toBeNull());

  it("rechaza lo que no es un texto", () => {
    for (const value of [undefined, null, 3, ["/es/projects"]]) expect(safeNextPath(value)).toBeNull();
  });
});

describe("loginPath y afterLoginPath", () => {
  it("lleva la página pedida codificada", () => {
    expect(loginPath("es", "/es/projects/1?scene=2")).toBe("/es/login?next=%2Fes%2Fprojects%2F1%3Fscene%3D2");
  });
  it("sin página válida, el ingreso a secas y la biblioteca", () => {
    expect(loginPath("en")).toBe("/en/login");
    expect(loginPath("en", "//sitio.com")).toBe("/en/login");
    expect(afterLoginPath("en", "//sitio.com")).toBe("/en/projects");
    expect(afterLoginPath("en", undefined)).toBe("/en/projects");
    expect(afterLoginPath("en", "/en/account")).toBe("/en/account");
  });
  it("viniendo de una demo, no vuelve a sus libros", () => {
    for (const book of ["/es/projects/1", "/es/projects/1?scene=2", "/es/projects/1/entities/new"]) {
      expect(afterLoginPath("es", book, true), book).toBe("/es/projects");
      expect(afterLoginPath("es", book), book).toBe(book);
    }
  });
  it("viniendo de una demo, respeta las demás páginas", () => {
    for (const path of ["/es/account", "/es/templates/place", "/es/projects"]) {
      expect(afterLoginPath("es", path, true), path).toBe(path);
    }
  });
  it("isProtected compara segmentos completos", () => {
    expect(isProtected("/account")).toBe(true);
    expect(isProtected("/accounts")).toBe(false);
  });
});
