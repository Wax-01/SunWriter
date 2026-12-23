import { describe, expect, it } from "vitest";
import { contentDisposition, exportFileName } from "./filename";

describe("exportFileName", () => {
  it("conserva acentos y eñes, con una versión ASCII", () => {
    expect(exportFileName("La canción del ñandú", "pdf", "es")).toEqual({
      name: "La canción del ñandú.pdf", ascii: "La cancion del nandu.pdf",
    });
  });

  it("quita comillas, saltos de línea, barras y puntos de los extremos", () => {
    const { name } = exportFileName('..\\..//etc/"pa\r\nsswd" <a|b>?*: .', "docx", "es");
    expect(name).toBe("etc pa sswd a b.docx");
  });

  it("si no queda ninguna letra o número, usa el nombre genérico del idioma", () => {
    expect(exportFileName("*** ??? «»", "pdf", "es").name).toBe("manuscrito.pdf");
    expect(exportFileName("\u0000\u0001", "docx", "en").name).toBe("manuscript.docx");
  });

  it("otro alfabeto: se conserva en filename* y la versión ASCII es la genérica", () => {
    expect(exportFileName("Война", "pdf", "es")).toEqual({ name: "Война.pdf", ascii: "manuscrito.pdf" });
  });

  it("corta los títulos largos sin partir un emoji", () => {
    const { name } = exportFileName(`${"a".repeat(99)}😀sobra`, "pdf", "es");
    expect(name).toBe(`${"a".repeat(99)}😀.pdf`);
  });
});

describe("contentDisposition", () => {
  it("es una sola línea, con filename y filename* codificado", () => {
    const value = contentDisposition("L'été (2)\n\"x\"", "pdf", "es");
    expect(value).toBe(
      "attachment; filename=\"L ete 2 x.pdf\"; filename*=UTF-8''L%27%C3%A9t%C3%A9%20%282%29%20x.pdf",
    );
    // Lo que de verdad importa: se puede poner en una cabecera.
    expect(() => new Headers({ "Content-Disposition": value })).not.toThrow();
  });
});
