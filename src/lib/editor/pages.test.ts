import { describe, expect, it } from "vitest";
import { estimatedPages, pagesText, totalWords } from "./pages";

const dict = { zero: "0 páginas", one: "cerca de 1 página", other: "unas {n} páginas" };
const scene = (id: string, word_count: number) => ({ id, word_count });

describe("estimado de páginas", () => {
  it("250 palabras por página, redondeando hacia arriba", () => {
    expect([0, 1, 250, 251, 500, 501].map(estimatedPages)).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it("texto en cero, singular y plural", () => {
    expect(pagesText(0, dict)).toBe("0 páginas");
    expect(pagesText(250, dict)).toBe("cerca de 1 página");
    expect(pagesText(3000, dict)).toBe("unas 12 páginas");
  });

  it("suma palabras y no páginas ya redondeadas", () => {
    expect(estimatedPages(totalWords([scene("a", 10), scene("b", 10), scene("c", 10)], new Map()))).toBe(1);
  });

  it("las escenas con texto sin guardar cuentan con lo escrito en vivo, también si quedan en cero", () => {
    const scenes = [scene("a", 100), scene("b", 200), scene("c", 50)];
    expect(totalWords(scenes, new Map([["b", 260]]))).toBe(410);
    expect(totalWords(scenes, new Map([["a", 0], ["b", 260]]))).toBe(310);
    expect(totalWords(scenes, new Map([["otra", 999]]))).toBe(350);
  });
});
