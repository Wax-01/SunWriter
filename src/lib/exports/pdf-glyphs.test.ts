import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PDF_GLYPH_RANGES, pdfSupports } from "./pdf-glyphs";

// fontkit viene con pdfmake (lo usa pdfkit): lee la tabla de caracteres del archivo de la fuente.
const fontkit = createRequire(import.meta.url)("fontkit") as { openSync: (path: string) => { characterSet: number[] } };
const font = fileURLToPath(new URL("../../../assets/fonts/liberation-serif/LiberationSerif-Regular.ttf", import.meta.url));

describe("caracteres de la letra del PDF", () => {
  it("los rangos coinciden con el archivo de la fuente", () => {
    const listed = PDF_GLYPH_RANGES.flatMap(([from, to]) => Array.from({ length: to - from + 1 }, (_, i) => from + i));
    expect(listed).toEqual([...fontkit.openSync(font).characterSet].sort((a, b) => a - b));
  });

  it("un texto vale solo si tiene todos sus símbolos", () => {
    for (const value of ["* * *", "~", "• • •", "§", "♦ ♥", "—"]) expect(pdfSupports(value), value).toBe(true);
    for (const value of ["★", "⁂", "❦", "🌻", "* ✦ *"]) expect(pdfSupports(value), value).toBe(false);
  });
});
