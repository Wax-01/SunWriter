import { describe, expect, it } from "vitest";
import {
  buildFragments, cleanQuery, containsWholeWord, findMatches, FRAGMENT_SIZE, likeContains, nonAsciiChars,
  normalizeWithMap, type CharTable,
} from "./text";

// Lo que devolvería sunwriter.normalize_text para estos caracteres (la integración comprueba que coincide).
const table: CharTable = new Map([
  ["á", "a"], ["é", "e"], ["ó", "o"], ["Á", "a"], ["ñ", "n"], ["œ", "oe"], ["ß", "ss"], ["\u0301", ""],
]);
const normalize = (text: string) => normalizeWithMap(text, table).normalized;
/** Lo que se resaltaría en el texto original. */
const marked = (text: string, needle: string) => findMatches(text, needle, table).map((m) => text.slice(m.start, m.end));

describe("consulta y patrón", () => {
  it("junta los espacios seguidos, también los saltos de línea", () => {
    expect(cleanQuery("  el \n\t  faro  ")).toBe("el faro");
    expect(cleanQuery("   ")).toBe("");
  });

  it("escapa %, _ y \\ para LIKE", () => {
    expect(likeContains("100%_\\x")).toBe("%100\\%\\_\\\\x%");
  });

  it("solo pide a la BD los caracteres no ASCII, sin repetir", () => {
    expect(nonAsciiChars(["año ñu 🌅", "más"])).toEqual(["ñ", "🌅", "á"]);
  });
});

describe("coincidencias y posiciones", () => {
  it("sin distinguir tildes, mayúsculas ni la ñ, señalando el texto original", () => {
    expect(marked("Ángel y ANGEL, ángeles", "angel")).toEqual(["Ángel", "ANGEL", "ángel"]);
    expect(marked("El año", "ano")).toEqual(["año"]);
  });

  it("los caracteres que cambian de largo no desplazan las posiciones", () => {
    expect(marked("Œuvre: la œuvre", "oeuvre")).toEqual(["œuvre"]); // "Œ" no está en la tabla de la prueba
    expect(marked("œ œ faro", "faro")).toEqual(["faro"]);
    expect(marked("Straße vieja", "vieja")).toEqual(["vieja"]);
    expect(marked("cœur", "e")).toEqual(["œ"]);
  });

  it("una tilde suelta queda dentro de la coincidencia", () => {
    expect(marked("Jose\u0301 llegó", "jose")).toEqual(["Jose\u0301"]);
    expect(marked("Jose\u0301 llegó", "jose llego")).toEqual(["Jose\u0301 llegó"]);
  });

  it("emojis, principio y final del texto", () => {
    expect(marked("faro 🌅 y faro", "faro")).toEqual(["faro", "faro"]);
    expect(findMatches("🌅faro", "faro", table)).toEqual([{ start: 2, end: 6 }]);
  });

  it("no solapa ni cuenta dos veces el mismo carácter original", () => {
    expect(marked("aaaa", "aa")).toEqual(["aa", "aa"]);
    expect(marked("ß", "s")).toEqual(["ß"]);
    expect(marked("nada", "")).toEqual([]);
  });

  it("una frase no cruza párrafos", () => {
    expect(marked("el\nfaro", "el faro")).toEqual([]);
  });
});

describe("palabra entera", () => {
  it.each([
    ["ana abrio", true], ["dijo ana.", true], ["¿ana?", true], ["anabel", false], ["mariana", false],
    ["ana2", false], ["anabel y ana", true], ["🌅ana🌅", true],
  ])("«%s»", (text, expected) => {
    expect(containsWholeWord(text, "ana")).toBe(expected);
  });

  it("nombres de varias palabras y sin nada que buscar", () => {
    expect(containsWholeWord(normalize("Aureliano Buendía llegó"), normalize("aureliano buend"))).toBe(false);
    expect(containsWholeWord("ana maria.", "ana maria")).toBe(true);
    expect(containsWholeWord("ana", "")).toBe(false);
  });
});

describe("fragmentos", () => {
  const fragments = (text: string, needle: string) => buildFragments(text, findMatches(text, needle, table));
  const highlighted = (text: string, needle: string) =>
    fragments(text, needle).map((f) => f.matches.map((m) => f.text.slice(m.start, m.end)));
  const filler = (n: number) => "palabra ".repeat(n).trim();

  it("un texto corto sale entero, con las coincidencias cercanas juntas", () => {
    expect(fragments("El faro y el otro faro.", "faro")).toEqual([
      { text: "El faro y el otro faro.", matches: [{ start: 3, end: 7 }, { start: 18, end: 22 }] },
    ]);
  });

  it("en un texto largo recorta alrededor, sin cortar palabras", () => {
    const [f] = fragments(`${filler(60)} faro ${filler(60)}`, "faro");
    expect(f.text.length).toBeLessThanOrEqual(FRAGMENT_SIZE);
    expect(f.text.length).toBeGreaterThan(FRAGMENT_SIZE - 30);
    expect(f.text.split(" ").every((w) => w === "palabra" || w === "faro")).toBe(true);
    expect(f.text.slice(f.matches[0].start, f.matches[0].end)).toBe("faro");
  });

  it("coincidencia al principio y al final", () => {
    const start = fragments(`faro ${filler(60)}`, "faro")[0];
    expect(start.matches).toEqual([{ start: 0, end: 4 }]);
    const end = fragments(`${filler(60)} faro`, "faro")[0];
    expect(end.text.endsWith("faro")).toBe(true);
    expect(end.text.length).toBeGreaterThan(FRAGMENT_SIZE - 30);
  });

  it("no sale del párrafo", () => {
    expect(fragments("antes\nel faro\ndespués", "faro").map((f) => f.text)).toEqual(["el faro"]);
  });

  it("como mucho 3 fragmentos", () => {
    const text = Array.from({ length: 5 }, (_, i) => `faro ${i}`).join("\n");
    expect(findMatches(text, "faro", table)).toHaveLength(5);
    expect(highlighted(text, "faro")).toEqual([["faro"], ["faro"], ["faro"]]);
  });

  it("no parte un emoji por la mitad", () => {
    const [f] = fragments(`${"🌅".repeat(200)}xfaroy${"🌅".repeat(200)}`, "faro"); // sin espacios: el corte cae entre emojis
    expect(f.text).not.toMatch(/\p{Surrogate}/u);
    expect(f.text.slice(f.matches[0].start, f.matches[0].end)).toBe("faro");
  });
});
