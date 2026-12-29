import { describe, expect, it } from "vitest";
import { cleanSeparator, clipSeparator, cssString, DEFAULT_SEPARATOR, isValidSeparator } from "./separator";

describe("separador de escena", () => {
  it("vacío o solo espacios vuelve al inicial; los espacios de los extremos se quitan y los de dentro no", () => {
    for (const value of ["", "   ", "\n\t"]) expect(cleanSeparator(value), JSON.stringify(value)).toBe(DEFAULT_SEPARATOR);
    expect(cleanSeparator("  ~  ~  ")).toBe("~  ~");
  });

  it("sin ningún carácter visible cuenta como vacío; los emojis unidos se conservan", () => {
    for (const value of ["\u200B", "\u2060\u2060\u2060", "\u00AD", "\u202E", " \u200D \u200B ", "\uFE0F", "\u3164"]) {
      expect(cleanSeparator(value), JSON.stringify(value)).toBe(DEFAULT_SEPARATOR);
      expect(isValidSeparator(value), JSON.stringify(value)).toBe(false);
    }
    expect(cleanSeparator(`${"\u200B".repeat(10)}~`)).toBe(DEFAULT_SEPARATOR); // lo visible quedó fuera del recorte
    const family = "👩\u200D👧";
    expect(cleanSeparator(family)).toBe(family);
    expect(isValidSeparator(family)).toBe(true);
  });

  it("admite hasta 10 caracteres, contando un emoji como uno", () => {
    expect(isValidSeparator("a".repeat(10))).toBe(true);
    expect(isValidSeparator("a".repeat(11))).toBe(false);
    expect(isValidSeparator("🌻".repeat(10))).toBe(true);
    expect(isValidSeparator("")).toBe(false);
    expect(clipSeparator("🌻".repeat(12))).toBe("🌻".repeat(10));
    expect(cleanSeparator(`  ${"a".repeat(9)} bcd`)).toBe("a".repeat(9));
  });

  it("no admite saltos de línea, caracteres de control ni mitades sueltas", () => {
    for (const value of ["a\nb", "a\rb", "a\u2028b", "a\u0000b", "a\tb", "a\uD800"]) {
      expect(isValidSeparator(value), JSON.stringify(value)).toBe(false);
      expect(cleanSeparator(value), JSON.stringify(value)).toBe(value.startsWith("a\uD800") ? "a" : "ab");
    }
  });

  it("como cadena de CSS escapa comillas y barras", () => {
    expect(cssString("* * *")).toBe('"* * *"');
    expect(cssString('a"b\\c')).toBe('"a\\"b\\\\c"');
    expect(cssString('";}x{')).toBe('"\\";}x{"');
  });
});
