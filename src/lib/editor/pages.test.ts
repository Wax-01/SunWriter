import { describe, expect, it } from "vitest";
import { estimatedPages, pagesText, totalWords, WORDS_PER_PAGE } from "./pages";

const dict = { zero: "0 páginas", one: "cerca de 1 página", other: "unas {n} páginas" };
const scene = (id: string, word_count: number) => ({ id, word_count });

describe("estimado de páginas", () => {
  it("250 palabras por página, redondeando hacia arriba", () => {
    expect(WORDS_PER_PAGE).toBe(250);
    expect([0, 1, 250, 251, 500, 501].map(estimatedPages)).toEqual([0, 1, 1, 2, 2, 3]);
  });

  it("texto en cero, singular y plural", () => {
    expect(pagesText(0, dict)).toBe("0 páginas");
    expect(pagesText(250, dict)).toBe("cerca de 1 página");
    expect(pagesText(3000, dict)).toBe("unas 12 páginas");
  });

  it("suma palabras y no páginas ya redondeadas", () => {
    expect(estimatedPages(totalWords([scene("a", 10), scene("b", 10), scene("c", 10)], null))).toBe(1);
  });

  it("la escena abierta cuenta con lo escrito en vivo", () => {
    const scenes = [scene("a", 100), scene("b", 200)];
    expect(totalWords(scenes, { sceneId: "b", count: 260 })).toBe(360);
    expect(totalWords(scenes, { sceneId: "otra", count: 999 })).toBe(300);
  });
});
