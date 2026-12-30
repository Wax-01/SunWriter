import { describe, expect, it } from "vitest";
import { bookStats, countCharacters, counterFigure, currentChapter, latestDocs, liveCounts } from "./book-stats";
import { createSaverRegistry } from "./autosave";
import { createMemoryDraftStore } from "./drafts";

const scene = (id: string, word_count: number) => ({ id, word_count });
const chapter = (id: string, ...scenes: ReturnType<typeof scene>[]) => ({ id, title: `Capítulo ${id}`, scenes });
const none = new Map<string, number>();
const book = [chapter("1", scene("a", 100), scene("b", 200)), chapter("2", scene("c", 1000)), chapter("3")];

describe("conteos en vivo", () => {
  const saver = (sceneId: string, text: string | null, dirty = true) => ({
    sceneId,
    getState: () => ({ dirty }),
    content: () => (text === null ? null : { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }),
  });

  it("cuenta las escenas con texto sin guardar; las guardadas vuelven a la cifra del servidor", () => {
    const live = liveCounts([saver("a", "uno — dos"), saver("b", "tres", false), saver("c", null)], null);
    expect([...live]).toEqual([["a", 2]]);
  });

  it("la abierta cuenta con lo que dice su hoja, tenga o no algo pendiente", () => {
    expect([...liveCounts([saver("a", "uno dos")], { sceneId: "a", count: 7 })]).toEqual([["a", 7]]);
    expect([...liveCounts([], { sceneId: "b", count: 0 })]).toEqual([["b", 0]]);
  });
});

describe("textos para la información del libro", () => {
  const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
  // El registro de verdad: de su regla depende qué autoguardado manda. Sin red, lo escrito queda pendiente.
  const registry = createSaverRegistry({
    userId: "u",
    tabId: "t",
    api: { saveContent: async () => ({ ok: false, error: { status: 0, code: "network" } }), getScene: async () => ({ ok: false, error: { status: 0, code: "network" } }) },
    drafts: createMemoryDraftStore(),
    clock: { now: () => 0, set: () => 0, clear: () => {} },
  });
  const newer = (sceneId: string, version: number) => registry.newerThan(sceneId, version);
  registry.create("pendiente", 1).change(() => doc("sin guardar"));
  registry.create("borrada", 1).change(() => doc("borrada en otra pestaña"));
  registry.create("limpia", 1);

  it("manda lo pendiente, también de una escena que el servidor ya no devuelve", () => {
    const fetched = [
      { id: "pendiente", version: 1, content: doc("viejo") },
      { id: "limpia", version: 1, content: doc("del servidor") },
      { id: "fuera", version: 1, content: doc("no está en la estructura") },
    ];
    const docs = latestDocs(["pendiente", "borrada", "limpia", "perdida"], fetched, newer);
    expect([...docs]).toEqual([
      ["pendiente", doc("sin guardar")],
      ["borrada", doc("borrada en otra pestaña")],
      ["limpia", doc("del servidor")],
    ]);
  });
});

describe("contador", () => {
  it("enseña el libro o el capítulo de la escena abierta, según lo elegido", () => {
    expect(counterFigure(book, none, "b", "book")).toEqual({ scope: "book", words: 1300, canToggle: true });
    expect(counterFigure(book, none, "b", "chapter")).toEqual({ scope: "chapter", words: 300, canToggle: true });
    expect(currentChapter(book, "c")?.id).toBe("2");
  });

  it("sin escena abierta, o con una que no está en el libro, es el total y no se puede alternar", () => {
    for (const openId of [null, "otra"]) {
      expect(counterFigure(book, none, openId, "chapter")).toEqual({ scope: "book", words: 1300, canToggle: false });
    }
  });

  it("da las mismas cifras que la información del libro, con lo no guardado", () => {
    const live = new Map([["a", 150], ["c", 10]]);
    const stats = bookStats(book, live);
    expect(counterFigure(book, live, "a", "book").words).toBe(stats.words);
    expect(stats.words).toBe(360);
    expect(counterFigure(book, live, "a", "chapter").words).toBe(stats.longest!.words);
  });
});

describe("cifras del libro", () => {
  it("suma por capítulo, con promedio entre todos (también los vacíos) y el más largo", () => {
    expect(bookStats(book, none)).toEqual({
      pages: 6, chapters: 3, scenes: 3, words: 1300, average: 433,
      longest: { number: 2, title: "Capítulo 2", words: 1000 },
    });
  });

  it("en un empate, el capítulo más largo es el primero", () => {
    expect(bookStats([chapter("1", scene("a", 5)), chapter("2", scene("b", 5))], none).longest?.number).toBe(1);
  });

  it("un libro vacío, con o sin capítulos, no tiene capítulo más largo", () => {
    expect(bookStats([], none)).toEqual({ pages: 0, chapters: 0, scenes: 0, words: 0, average: 0, longest: null });
    expect(bookStats([chapter("1", scene("a", 0))], none).longest).toBeNull();
  });
});

describe("caracteres", () => {
  it("con y sin espacios, sin contar los saltos de línea", () => {
    expect(countCharacters(["Era él.\nSí", "no  "])).toEqual({ withSpaces: 13, withoutSpaces: 10 });
    expect(countCharacters([])).toEqual({ withSpaces: 0, withoutSpaces: 0 });
  });

  it("una letra con tilde es un carácter, también si llega descompuesta", () => {
    expect(countCharacters(["e\u0301 🌞"])).toEqual({ withSpaces: 3, withoutSpaces: 2 });
  });
});
