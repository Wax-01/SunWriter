import { describe, expect, it } from "vitest";
import { characterNames, repeatedWords, splitWords } from "./repeated-words";

const top = (text: string, names: string[] = []) => repeatedWords([text], names).top.map(({ word, count }) => [word, count]);

describe("separar palabras", () => {
  it("no distingue mayúsculas ni signos de diálogo; las tildes sí separan", () => {
    expect(splitWords("—¿Papá? —dijo el PAPA—. «Papá», repitió…")).toEqual(["papá", "dijo", "el", "papa", "papá", "repitió"]);
    expect(splitWords("Cancio\u0301n canción")).toEqual(["canción", "canción"]);
  });

  it("un guion o un apóstrofo unen; una raya separa", () => {
    expect(splitWords("franco-alemán don't don’t mesa—silla -hola")).toEqual(["franco-alemán", "don't", "don't", "mesa", "silla", "hola"]);
  });

  it("«Ana's» es «Ana»", () => {
    expect(splitWords("Ana's ANA’S Ana")).toEqual(["ana", "ana", "ana"]);
  });
});

describe("palabras más repetidas", () => {
  it("junta mayúsculas y puntuación, y deja fuera las palabras vacías de los dos idiomas", () => {
    expect(top("La luna y la Luna. The moon, the MOON! ¿Luna? Era de ella.")).toEqual([["luna", 3], ["moon", 2]]);
  });

  it("los adverbios comunes no salen; los de «-mente» y «-ly» con significado propio, sí", () => {
    expect(top("No, ya muy lejos. Not very far there. Lentamente, slowly.")).toEqual([["far", 1], ["lentamente", 1], ["slowly", 1]]);
  });

  it("los modales del inglés no salen, tampoco contraídos; «let's» no oculta el verbo «let»", () => {
    const text = "I can't, won’t, couldn't. You will, we would, she may; it cannot, they must've. Let's go. Let him, let them.";
    expect(top(text)).toEqual([["let", 2], ["go", 1]]);
  });

  it("excluye los nombres completos y cada parte, con o sin tilde", () => {
    const names = ["María José de la Vega", "Jean-Pierre", "Ana"];
    expect(top("Maria jose Vega María Jean-Pierre Jean Pierre Ana's puerta", names)).toEqual([["puerta", 1]]);
  });

  it("excluye una compuesta si todas sus partes son nombres, no si solo lo es una", () => {
    expect(top("Ana-María ana-maria Jean-Pierre Ana-Belén", ["Ana", "María", "Jean Pierre"])).toEqual([["ana-belén", 1]]);
  });

  it("la ñ no es una n con tilde", () => {
    expect(top("pena Peña", ["Peña"])).toEqual([["pena", 1]]);
  });

  it("excluye las fichas de todos los grupos salvo «Lugares» por defecto", () => {
    const names = characterNames(
      [{ group_id: "c", name: "Luz" }, { group_id: "p", name: "Casa del Río" }, { group_id: "own", name: "Nix" }],
      [{ id: "c", builtin: "characters" }, { id: "p", builtin: "places" }, { id: "own", builtin: null }],
    );
    expect(top("Luz casa río Nix", names)).toEqual([["casa", 1], ["río", 1]]);
  });

  it("las cifras solas no entran", () => {
    expect(top("1990 1990 3 año2 año2")).toEqual([["año2", 2]]);
  });

  it("da 5 como mucho; en un empate va primero la que aparece antes en el capítulo", () => {
    const result = repeatedWords(["uvas peras", "kiwis higos limas moras peras"], []).top;
    expect(result.map((r) => r.word)).toEqual(["peras", "uvas", "kiwis", "higos", "limas"]);
  });

  it("con menos de 5 da las que hay; dice si no había ninguna palabra", () => {
    expect(repeatedWords(["sol sol"], [])).toEqual({ words: true, top: [{ word: "sol", count: 2 }] });
    expect(repeatedWords(["", "— …"], [])).toEqual({ words: false, top: [] });
    expect(repeatedWords(["de la Ana"], ["Ana"])).toEqual({ words: true, top: [] });
  });
});
