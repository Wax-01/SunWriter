import { describe, expect, it } from "vitest";
import { defaultPalette, paletteInitScript, palettes, parsePaletteCookie } from "./palette";

describe("estilo", () => {
  it("lee cada estilo de la cookie y, sin cookie válida, Neutra", () => {
    for (const palette of palettes) {
      expect(parsePaletteCookie(`sw_palette=${palette}`)).toBe(palette);
      expect(parsePaletteCookie(`a=1; sw_palette=${palette}; b=2`)).toBe(palette);
    }
    for (const c of ["", "sw_palette=", "sw_palette=otro", "sw_palette=neutralx", "xsw_palette=neutral", "a=1"]) {
      expect(parsePaletteCookie(c), c).toBe("neutral");
    }
  });

  it("el script en línea pone data-palette con la cookie de cualquier estilo menos Neutra, también Jardín", () => {
    const run = (cookie: string) => {
      const attrs: Record<string, string> = {};
      new Function("document", paletteInitScript)({
        cookie, documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      });
      return attrs;
    };
    for (const palette of palettes.filter((p) => p !== defaultPalette)) {
      expect(run(`x=1; sw_palette=${palette}`)).toEqual({ "data-palette": palette });
    }
    expect(run("sw_palette=garden")).toEqual({ "data-palette": "garden" });
    for (const c of ["", "sw_palette=neutral", "sw_palette=otro"]) expect(run(c), c).toEqual({});
  });
});
