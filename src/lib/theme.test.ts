import { describe, expect, it } from "vitest";
import { isThemeChoice, parseThemeCookie, themeInitScript, toggledTheme } from "./theme";

describe("tema", () => {
  it("al alternar da el contrario de lo que se ve: sin elección manda el sistema", () => {
    expect(toggledTheme("system", false)).toBe("dark");
    expect(toggledTheme("system", true)).toBe("light");
    expect(toggledTheme("light", true)).toBe("dark");
    expect(toggledTheme("dark", false)).toBe("light");
  });

  it("lee light y dark de la cookie y, sin cookie válida, system", () => {
    expect(parseThemeCookie("sw_theme=dark")).toBe("dark");
    expect(parseThemeCookie("a=1; sw_theme=light; b=2")).toBe("light");
    for (const c of ["", "sw_theme=", "sw_theme=system", "sw_theme=otro", "xsw_theme=dark", "a=1"]) {
      expect(parseThemeCookie(c), c).toBe("system");
    }
  });
  it("isThemeChoice acepta solo los tres estados", () => {
    for (const v of ["system", "light", "dark"]) expect(isThemeChoice(v)).toBe(true);
    for (const v of ["", "auto", null, undefined]) expect(isThemeChoice(v)).toBe(false);
  });
  it("el script en línea pone data-theme solo con una cookie light o dark", () => {
    const attrs: Record<string, string> = {};
    const run = (cookie: string) => {
      for (const k of Object.keys(attrs)) delete attrs[k];
      new Function("document", themeInitScript)({
        cookie, documentElement: { setAttribute: (k: string, v: string) => (attrs[k] = v) },
      });
      return { ...attrs };
    };
    expect(run("sw_theme=dark")).toEqual({ "data-theme": "dark" });
    expect(run("x=1; sw_theme=light")).toEqual({ "data-theme": "light" });
    expect(run("")).toEqual({});
    expect(run("sw_theme=system")).toEqual({});
  });
});
