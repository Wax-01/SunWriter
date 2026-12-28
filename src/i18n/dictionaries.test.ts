import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";

/** Rutas "a.b.c" de todas las cadenas de un objeto anidado. */
function leaves(obj: unknown, prefix = ""): { path: string; value: unknown }[] {
  if (typeof obj === "object" && obj !== null) {
    return Object.entries(obj).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
  }
  return [{ path: prefix, value: obj }];
}

describe("diccionarios", () => {
  const esLeaves = leaves(es);
  const enLeaves = leaves(en);

  it("es y en tienen exactamente las mismas claves", () => {
    expect(enLeaves.map((l) => l.path).sort()).toEqual(esLeaves.map((l) => l.path).sort());
  });

  it("no hay cadenas vacías ni valores que no sean texto", () => {
    for (const l of [...esLeaves, ...enLeaves]) {
      expect(typeof l.value, l.path).toBe("string");
      expect((l.value as string).trim().length, l.path).toBeGreaterThan(0);
    }
  });

  it("los marcadores {valor} son los mismos en los dos idiomas", () => {
    const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");
    for (const e of esLeaves) {
      const other = enLeaves.find((l) => l.path === e.path)!;
      expect(marks(other.value as string), e.path).toBe(marks(e.value as string));
    }
  });

  it("en no repite los textos de es (está traducido)", () => {
    // Excepciones legítimas: el nombre de la app, los nombres de los idiomas y palabras que se escriben igual.
    const same = new Set(["common.appName", "meta.title", "nav.languageNames.es", "nav.languageNames.en", "editor.sizes.normal", "landing.footer.cookies"]);
    for (const e of esLeaves) {
      const other = enLeaves.find((l) => l.path === e.path)!;
      if (!same.has(e.path)) expect(other.value, e.path).not.toBe(e.value);
    }
  });
});
