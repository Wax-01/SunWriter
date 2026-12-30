import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES, MODES, PALETTES, PROJECTS_VIEWS, resolvePreferences, SHEET_FONT_SIZES, SHEET_FONTS, updatePreferencesSchema,
} from "./schemas";

describe("valores por defecto", () => {
  it("modo claro, estilo Neutra, letra Georgia, los dos paneles abiertos, menciones sin resaltar y sin ayudas al escribir", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      mode: "light", palette: "neutral", sheetFont: "serif", structurePanelCollapsed: false, entityPanelCollapsed: false,
      highlightMentions: false, sheetFontSize: "normal", hideSceneTitles: false, autoDash: false, sceneSeparator: "* * *",
      spaceBetweenScenes: false, wordCountScope: "book", projectsView: "rows",
    });
  });

  it("la letra de la hoja admite las cuatro, con los valores guardados de antes", () => {
    expect([...SHEET_FONTS]).toEqual(["serif", "literata", "geist", "sans"]);
  });

  it("spaceBetweenScenes solo admite booleanos", () => {
    expect(updatePreferencesSchema.safeParse({ spaceBetweenScenes: true }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ spaceBetweenScenes: "true" }).success).toBe(false);
    expect(resolvePreferences({ spaceBetweenScenes: 1 }).spaceBetweenScenes).toBe(false);
  });

  it("wordCountScope solo admite el libro o el capítulo", () => {
    for (const wordCountScope of ["book", "chapter"]) expect(updatePreferencesSchema.safeParse({ wordCountScope }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ wordCountScope: "scene" }).success).toBe(false);
    expect(resolvePreferences({ wordCountScope: "scene" }).wordCountScope).toBe("book");
  });

  it("projectsView admite filas o recuadros, y por defecto son filas", () => {
    expect([...PROJECTS_VIEWS]).toEqual(["rows", "cards"]);
    expect(resolvePreferences({}).projectsView).toBe("rows");
    for (const projectsView of PROJECTS_VIEWS) {
      expect(updatePreferencesSchema.safeParse({ projectsView }).success).toBe(true);
      expect(resolvePreferences({ projectsView }).projectsView).toBe(projectsView);
    }
    expect(updatePreferencesSchema.safeParse({ projectsView: "table" }).success).toBe(false);
    // Un valor guardado que ya no existe se lee como el inicial.
    expect(resolvePreferences({ projectsView: "table" }).projectsView).toBe("rows");
  });

  it("autoDash solo admite booleanos", () => {
    expect(updatePreferencesSchema.safeParse({ autoDash: true }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ autoDash: "true" }).success).toBe(false);
    expect(resolvePreferences({ autoDash: 1 }).autoDash).toBe(false);
  });

  it("el separador se guarda sin espacios en los extremos, vacío es el inicial y no admite más de 10 ni varias líneas", () => {
    const parse = (sceneSeparator: unknown) => updatePreferencesSchema.safeParse({ sceneSeparator });
    expect(parse("  ~ ~  ").data).toEqual({ sceneSeparator: "~ ~" });
    expect(parse("   ").data).toEqual({ sceneSeparator: "* * *" });
    expect(parse("\u200B\u2060").data).toEqual({ sceneSeparator: "* * *" });
    expect(resolvePreferences({ sceneSeparator: "\u200B" }).sceneSeparator).toBe("* * *");
    for (const value of ["a".repeat(11), "a\nb", 5, null]) expect(parse(value).success, String(value)).toBe(false);
    expect(resolvePreferences({ sceneSeparator: "a".repeat(11) }).sceneSeparator).toBe("* * *");
    expect(resolvePreferences({ sceneSeparator: "⁂" }).sceneSeparator).toBe("⁂");
  });

  it("sheetFontSize admite cuatro tamaños y hideSceneTitles solo booleanos", () => {
    expect([...SHEET_FONT_SIZES]).toEqual(["small", "normal", "large", "xlarge"]);
    for (const sheetFontSize of SHEET_FONT_SIZES) expect(updatePreferencesSchema.safeParse({ sheetFontSize }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ sheetFontSize: "huge" }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ hideSceneTitles: true }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ hideSceneTitles: "true" }).success).toBe(false);
    expect(resolvePreferences({ sheetFontSize: "huge", hideSceneTitles: 1 })).toEqual(DEFAULT_PREFERENCES);
  });

  it("highlightMentions se acepta en el PATCH solo como booleano", () => {
    expect(updatePreferencesSchema.safeParse({ highlightMentions: true }).success).toBe(true);
    expect(updatePreferencesSchema.safeParse({ highlightMentions: "sí" }).success).toBe(false);
    expect(resolvePreferences({ highlightMentions: true }).highlightMentions).toBe(true);
    expect(resolvePreferences({ highlightMentions: 1 }).highlightMentions).toBe(false);
  });
});

describe("resolvePreferences", () => {
  it("sin nada guardado, devuelve los valores por defecto (sin compartir el objeto)", () => {
    for (const stored of [null, undefined, {}, [], "texto", 5]) {
      const resolved = resolvePreferences(stored);
      expect(resolved).toEqual(DEFAULT_PREFERENCES);
      expect(resolved).not.toBe(DEFAULT_PREFERENCES);
    }
  });

  it("respeta lo guardado y completa lo que falta", () => {
    expect(resolvePreferences({ mode: "dark", structurePanelCollapsed: true })).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", structurePanelCollapsed: true,
    });
  });

  it("un valor que ya no está en la lista (o es de otro tipo) se lee como el valor por defecto", () => {
    expect(resolvePreferences({
      mode: "sepia", palette: "violeta", sheetFont: 3, structurePanelCollapsed: "sí", entityPanelCollapsed: null,
    })).toEqual(DEFAULT_PREFERENCES);
    // Los campos válidos no se pierden por uno obsoleto.
    expect(resolvePreferences({ palette: "violeta", mode: "dark" })).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark" });
  });

  it("un `autumn` guardado antes del cambio de nombre se lee como el inicial", () => {
    expect(resolvePreferences({ palette: "autumn", mode: "dark" })).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral",
    });
    // Un Jardín elegido se respeta.
    expect(resolvePreferences({ palette: "garden" }).palette).toBe("garden");
  });

  it("ignora campos desconocidos guardados", () => {
    expect(resolvePreferences({ locale: "en", mode: "system" })).toEqual({ ...DEFAULT_PREFERENCES, mode: "system" });
  });
});

describe("esquema del PATCH", () => {
  const parse = (body: unknown) => updatePreferencesSchema.safeParse(body);
  /** Un error por campo: { campo: mensaje }. */
  const errors = (body: unknown) => {
    const r = parse(body);
    if (r.success) return null;
    return Object.fromEntries(r.error.issues.map((i) => [i.path.join("."), i.message]));
  };

  it("acepta un solo campo o varios, con cualquier valor de las listas", () => {
    expect(parse({ mode: "dark" }).success).toBe(true);
    expect(parse({ palette: "neutral", sheetFont: "sans", entityPanelCollapsed: true }).success).toBe(true);
    for (const mode of MODES) expect(parse({ mode }).success).toBe(true);
    for (const palette of PALETTES) expect(parse({ palette }).success).toBe(true);
    for (const sheetFont of SHEET_FONTS) expect(parse({ sheetFont }).success).toBe(true);
  });

  it("devuelve solo lo recibido, sin rellenar valores por defecto", () => {
    expect(parse({ mode: "dark" })).toMatchObject({ success: true, data: { mode: "dark" } });
    expect(Object.keys((parse({ mode: "dark" }) as { data: object }).data)).toEqual(["mode"]);
  });

  it("rechaza un valor desconocido, con el campo y las opciones", () => {
    const e = errors({ palette: "violeta" });
    expect(Object.keys(e!)).toEqual(["palette"]);
    expect(e!.palette).toContain("neutral, garden, sunflower, lighthouse, sunset");
  });

  it("rechaza un campo que no existe, nombrándolo", () => {
    expect(errors({ locale: "en" })).toEqual({ locale: "Preferencia desconocida." });
    expect(Object.keys(errors({ mode: "dark", foo: 1, bar: 2 })!).sort()).toEqual(["bar", "foo"]);
  });

  it("rechaza un tipo incorrecto, un error por campo", () => {
    expect(Object.keys(errors({ structurePanelCollapsed: "true", entityPanelCollapsed: 1, mode: 5 })!).sort()).toEqual([
      "entityPanelCollapsed", "mode", "structurePanelCollapsed",
    ]);
    expect(parse({ mode: null }).success).toBe(false);
  });

  it("rechaza un cuerpo vacío y lo que no es un objeto", () => {
    expect(errors({})).toEqual({ "": "Indica al menos una preferencia." });
    expect(parse({ mode: undefined }).success).toBe(false);
    for (const body of [null, [], "dark", 5]) expect(parse(body).success).toBe(false);
  });
});
