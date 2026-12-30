import { describe, expect, it } from "vitest";
import type { SearchBook } from "./client";
import { mergePages, sceneIds, splitFragment } from "./results";

describe("splitFragment", () => {
  const parts = (text: string, ...ranges: [number, number][]) =>
    splitFragment({ text, matches: ranges.map(([start, end]) => ({ start, end })) })
      .map((p) => (p.match ? `[${p.text}]` : p.text));

  it("coincidencias al principio, al final y pegadas", () => {
    expect(parts("faro azul", [0, 4])).toEqual(["[faro]", " azul"]);
    expect(parts("un faro", [3, 7])).toEqual(["un ", "[faro]"]);
    expect(parts("farofaro", [0, 4], [4, 8])).toEqual(["[faro]", "[faro]"]);
    expect(parts("faro", [0, 4])).toEqual(["[faro]"]);
    expect(parts("sin nada")).toEqual(["sin nada"]);
  });

  it("con emojis y tildes, en índices de String.slice", () => {
    const text = "🌅 el ángel 🌅";
    const start = text.indexOf("ángel");
    expect(parts(text, [start, start + 5])).toEqual(["🌅 el ", "[ángel]", " 🌅"]);
    // Una tilde suelta (dos unidades para una letra) queda dentro de la coincidencia.
    expect(parts("Jose\u0301 vino", [0, 5])).toEqual(["[Jose\u0301]", " vino"]);
  });
});

describe("mergePages", () => {
  const scene = (id: string) => ({ id, title: id, matchCount: 1, fragments: [] });
  const book = (id: string, ...chapters: [string, ...string[]][]): SearchBook => ({
    id, title: id,
    chapters: chapters.map(([c, ...scenes]) => ({ id: c, title: c, number: 1, numbering: null, scenes: scenes.map(scene) })),
  });

  it("junta un capítulo partido entre dos páginas y añade los demás", () => {
    expect(mergePages([book("a", ["1", "x"])], [book("a", ["1", "y"], ["2", "z"])]))
      .toEqual([book("a", ["1", "x", "y"], ["2", "z"])]);
  });

  it("da las escenas en orden de lectura", () => {
    expect(sceneIds([book("a", ["1", "x", "y"]), book("b", ["2", "z"])])).toEqual(["x", "y", "z"]);
  });

  it("junta un libro partido y añade los libros nuevos", () => {
    expect(mergePages([book("a", ["1", "x"])], [book("a", ["2", "y"]), book("b", ["3", "z"])]))
      .toEqual([book("a", ["1", "x"], ["2", "y"]), book("b", ["3", "z"])]);
  });

  it("no repite una escena que volvió a venir ni cambia lo que había", () => {
    const first = [book("a", ["1", "x"])];
    expect(mergePages(first, [book("a", ["1", "x", "y"])])).toEqual([book("a", ["1", "x", "y"])]);
    expect(first).toEqual([book("a", ["1", "x"])]);
  });
});
