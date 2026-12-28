import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES, MODES, PALETTES, resolvePreferences, SHEET_FONT_SIZES, SHEET_FONTS, updatePreferencesSchema,
} from "./schemas";

describe("valores por defecto", () => {
  it("modo claro, estilo Jardín, letra con serifa, los dos paneles abiertos y las menciones sin resaltar", () => {
    expect(DEFAULT_PREFERENCES).toEqual({
      mode: "light", palette: "garden", sheetFont: "serif", structurePanelCollapsed: false, entityPanelCollapsed: false,
      highlightMentions: false, sheetFontSize: "normal", hideSceneTitles: false,
    });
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

  it("cada valor por defecto es de su lista", () => {
    expect(MODES).toContain(DEFAULT_PREFERENCES.mode);
    expect(PALETTES).toContain(DEFAULT_PREFERENCES.palette);
    expect(SHEET_FONTS).toContain(DEFAULT_PREFERENCES.sheetFont);
  });

  it("las listas de hoy: tres modos, cuatro paletas y dos letras", () => {
    expect([...MODES]).toEqual(["light", "dark", "system"]);
    expect([...PALETTES]).toEqual(["garden", "sunflower", "lighthouse", "sunset", "neutral"]);
    expect([...SHEET_FONTS]).toEqual(["serif", "sans"]);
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

  it("un `autumn` guardado antes del cambio de nombre se lee como Jardín", () => {
    expect(resolvePreferences({ palette: "autumn", mode: "dark" })).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "garden",
    });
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
    expect(e!.palette).toContain("garden, sunflower, lighthouse, sunset, neutral");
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
