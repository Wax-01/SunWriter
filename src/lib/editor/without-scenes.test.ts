import { describe, expect, it } from "vitest";
import { chapterStep, chapterTarget, partNames, startStep, welcomeAction } from "./without-scenes";

const chapter = (id: string, ...scenes: string[]) => ({ id, scenes: scenes.map((s) => ({ id: s })) });

describe("cuadro de bienvenida", () => {
  it("sin capítulos crea los dos; con capítulos vacíos, la escena en el primero", () => {
    expect(welcomeAction([])).toEqual({ kind: "chapter" });
    expect(welcomeAction([chapter("a"), chapter("b")])).toEqual({ kind: "scene", chapterId: "a" });
  });

  it("con alguna escena no se enseña, esté en el capítulo que esté", () => {
    expect(welcomeAction([chapter("a"), chapter("b", "1")])).toBeNull();
  });
});

describe("partes de un capítulo", () => {
  it("con una se llama como el capítulo; con varias dice cuál es", () => {
    const names = new Map([["a", "Capítulo 1"], ["b", "El faro"]]);
    expect([...partNames([chapter("a", "1"), chapter("b", "2", "3")], names, "{chapter}, parte {n}")]).toEqual([
      ["1", "Capítulo 1"], ["2", "El faro, parte 1"], ["3", "El faro, parte 2"],
    ]);
  });

  it("un capítulo lleva a la parte abierta o a la primera; vacío, a ninguna", () => {
    const two = chapter("a", "1", "2");
    expect(chapterTarget(two, "2")).toBe("2");
    expect(chapterTarget(two, "otra")).toBe("1");
    expect(chapterTarget(two, null)).toBe("1");
    expect(chapterTarget(chapter("b"), "1")).toBeNull();
  });
});

describe("qué falta por crear cuando llega el turno", () => {
  it("el botón del cuadro no crea lo que ya creó lo que iba delante", () => {
    expect(startStep([])).toEqual({ kind: "chapter" });
    expect(startStep([chapter("a")])).toEqual({ kind: "scene", chapterId: "a" });
    expect(startStep([chapter("a"), chapter("b", "1", "2")])).toEqual({ kind: "open", sceneId: "1" });
  });

  it("entrar en un capítulo que ya tiene escena la abre en vez de crear otra", () => {
    const chapters = [chapter("a"), chapter("b", "1", "2")];
    expect(chapterStep(chapters, "a")).toEqual({ kind: "scene", chapterId: "a" });
    expect(chapterStep(chapters, "b")).toEqual({ kind: "open", sceneId: "1" });
    expect(chapterStep(chapters, "borrado")).toBeNull();
  });
});
