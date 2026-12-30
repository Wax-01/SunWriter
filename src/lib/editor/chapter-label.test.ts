import { describe, expect, it } from "vitest";
import { chapterLabel, chapterLabels, chapterNumbers, spokenNumbering, toRoman } from "./chapter-label";

const words = { numbered: "Capítulo {n}", untitled: "Capítulo sin título" };
const chapter = (id: string, title = "", numbered = true) => ({ id, title, numbered });

describe("números romanos", () => {
  it("escribe las formas que restan", () => {
    expect([1, 4, 9, 14, 40, 90, 400, 1999, 2026].map(toRoman))
      .toEqual(["I", "IV", "IX", "XIV", "XL", "XC", "CD", "MCMXCIX", "MMXXVI"]);
  });
});

describe("numeración por orden", () => {
  it("los capítulos sin número no gastan el suyo, estén donde estén", () => {
    const book = [chapter("p", "Prólogo", false), chapter("a"), chapter("x", "Extra", false), chapter("b")];
    expect(chapterNumbers(book)).toEqual([null, 1, null, 2]);
  });

  it("al mover un capítulo cambia el número y el título se conserva", () => {
    const a = chapter("a", "La llegada");
    const b = chapter("b", "La marcha");
    expect([...chapterLabels([a, b], "arabic", words).values()]).toEqual(["1. La llegada", "2. La marcha"]);
    expect([...chapterLabels([b, a], "arabic", words).values()]).toEqual(["1. La marcha", "2. La llegada"]);
  });
});

describe("nombre del capítulo", () => {
  it("con números, con y sin título", () => {
    expect(chapterLabel({ title: "", number: 3 }, "arabic", words)).toBe("Capítulo 3");
    expect(chapterLabel({ title: "", number: 3 }, "roman", words)).toBe("Capítulo III");
    expect(chapterLabel({ title: "La llegada", number: 3 }, "roman", words)).toBe("III. La llegada");
  });

  it("solo el número: sin título es la cifra, con título como los demás", () => {
    expect(chapterLabel({ title: "", number: 3 }, "arabic_plain", words)).toBe("3");
    expect(chapterLabel({ title: "", number: 3 }, "roman_plain", words)).toBe("III");
    expect(chapterLabel({ title: "La llegada", number: 3 }, "arabic_plain", words)).toBe("3. La llegada");
    expect(chapterLabel({ title: "La llegada", number: 3 }, "roman_plain", words)).toBe("III. La llegada");
    expect(chapterLabel({ title: "Epílogo", number: null }, "roman_plain", words)).toBe("Epílogo");
  });

  it("para el lector de pantalla, solo el número vuelve a llevar «Capítulo»", () => {
    expect(chapterLabel({ title: "", number: 3 }, spokenNumbering("arabic_plain"), words)).toBe("Capítulo 3");
    expect(chapterLabel({ title: "", number: 3 }, spokenNumbering("roman_plain"), words)).toBe("Capítulo III");
    expect([spokenNumbering("none"), spokenNumbering(null)]).toEqual(["none", null]);
  });

  it("con título propio o sin número, solo el título", () => {
    expect(chapterLabel({ title: "La llegada", number: 3 }, "none", words)).toBe("La llegada");
    expect(chapterLabel({ title: "", number: 3 }, "none", words)).toBe("Capítulo sin título");
    expect(chapterLabel({ title: "Epílogo", number: null }, "roman", words)).toBe("Epílogo");
    expect(chapterLabel({ title: "", number: null }, "arabic", words)).toBe("Capítulo sin título");
  });

  it("sin elegir todavía, números arábigos", () => {
    expect(chapterLabel({ title: "", number: 1 }, null, words)).toBe("Capítulo 1");
  });

  it("un título con «$» se copia tal cual", () => {
    expect(chapterLabel({ title: "$& y $1", number: 2 }, "arabic", words)).toBe("2. $& y $1");
  });
});
