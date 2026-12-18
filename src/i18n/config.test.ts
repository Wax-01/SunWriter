import { describe, expect, it } from "vitest";
import { defaultLocale, hasLocale, matchLocale } from "./config";

describe("hasLocale", () => {
  it("acepta es y en", () => {
    expect(hasLocale("es")).toBe(true);
    expect(hasLocale("en")).toBe(true);
  });
  it("rechaza otros valores, mayúsculas, regiones y vacíos", () => {
    for (const v of ["fr", "ES", "es-CO", "", "login", undefined, null]) expect(hasLocale(v)).toBe(false);
  });
});

describe("matchLocale", () => {
  it("usa el español sin cabecera, vacía o con valores inválidos", () => {
    expect(defaultLocale).toBe("es");
    for (const v of [null, undefined, "", "   ", ";;;", "q=0.5", "*", ",,,"]) expect(matchLocale(v)).toBe("es");
  });
  it("compara solo el idioma, sin la región", () => {
    expect(matchLocale("es-CO")).toBe("es");
    expect(matchLocale("en-US")).toBe("en");
    expect(matchLocale("EN-gb")).toBe("en");
  });
  it("respeta los pesos q", () => {
    expect(matchLocale("en-US,en;q=0.9")).toBe("en");
    expect(matchLocale("fr;q=0.9,en;q=0.8,es;q=0.7")).toBe("en");
    expect(matchLocale("es;q=0.4,en;q=0.8")).toBe("en");
    expect(matchLocale("en;q=0.3,es;q=0.6")).toBe("es");
  });
  it("a igual peso gana el orden de la cabecera", () => {
    expect(matchLocale("en,es")).toBe("en");
    expect(matchLocale("es,en")).toBe("es");
  });
  it("ignora idiomas que no existen y cae en el español si no queda ninguno", () => {
    expect(matchLocale("fr-FR,de;q=0.8")).toBe("es");
    expect(matchLocale("fr-FR,de;q=0.8,en;q=0.5")).toBe("en");
  });
  it("ignora q=0 (no aceptable) y los q inválidos", () => {
    expect(matchLocale("en;q=0,es;q=0.1")).toBe("es");
    expect(matchLocale("es;q=0,en;q=0")).toBe("es");
    expect(matchLocale("en;q=abc")).toBe("es");
  });
  it("no se confunde con comodines", () => {
    expect(matchLocale("*;q=0.5,en;q=0.4")).toBe("en");
  });
});
