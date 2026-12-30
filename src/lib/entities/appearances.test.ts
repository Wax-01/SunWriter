import { describe, expect, it, vi } from "vitest";
import { appearanceCount, createAppearances, placesOf } from "./appearances";
import type { EntityEditApi } from "./client";

const books = [{ id: "libro", title: "Uno", withoutScenes: false, scenes: [] }];
const ok = { ok: true as const, data: { books } };
const fail = { ok: false as const, error: { status: 429, code: "rate_limited" } };

function setup() {
  const appearances = vi.fn<EntityEditApi["appearances"]>().mockResolvedValue(ok);
  return { appearances, store: createAppearances({ appearances }, "ficha") };
}
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe("apariciones en libros sin escenas", () => {
  const scene = (id: string, chapter: string, ...foundBy: ("mention" | "text")[]) =>
    ({ id, title: "", foundBy, chapter: { id: chapter, title: chapter, number: 1, numbering: null } });
  const book = (withoutScenes: boolean) => ({
    id: "libro", title: "Uno", withoutScenes,
    scenes: [scene("a", "1", "text"), scene("b", "1", "mention"), scene("c", "2", "mention")],
  });

  it("una entrada por capítulo, que lleva a la primera parte y junta cómo se encontró", () => {
    expect(placesOf(book(true)).map((p) => [p.id, p.foundBy])).toEqual([["a", ["mention", "text"]], ["c", ["mention"]]]);
    expect(placesOf(book(false)).map((p) => p.id)).toEqual(["a", "b", "c"]);
  });

  it("cuenta escenas, capítulos o lugares según los libros", () => {
    expect(appearanceCount([book(false)])).toEqual({ n: 3, unit: "scenes" });
    expect(appearanceCount([book(true)])).toEqual({ n: 2, unit: "chapters" });
    expect(appearanceCount([book(false), book(true)])).toEqual({ n: 5, unit: "places" });
    expect(appearanceCount([]).n).toBe(0);
  });
});

describe("apariciones de una ficha", () => {
  it("no se piden hasta abrirlas", async () => {
    const { appearances, store } = setup();
    expect(store.getState()).toEqual({ open: false, result: { phase: "idle" } });
    expect(appearances).not.toHaveBeenCalled();
    store.toggle();
    expect(store.getState()).toEqual({ open: true, result: { phase: "loading" } });
    await settle();
    expect(store.getState().result).toEqual({ phase: "ready", books });
    expect(appearances).toHaveBeenCalledWith("ficha");
  });

  it("cerrar y reabrir no gasta otra petición", async () => {
    const { appearances, store } = setup();
    store.toggle();
    await settle();
    store.toggle();
    expect(store.getState().open).toBe(false);
    store.toggle();
    expect(store.getState()).toEqual({ open: true, result: { phase: "ready", books } });
    expect(appearances).toHaveBeenCalledTimes(1);
  });

  it("cerrada con la petición en camino, la respuesta se guarda y no se repite", async () => {
    const { appearances, store } = setup();
    store.toggle();
    store.toggle();
    store.toggle();
    store.toggle();
    await settle();
    expect(store.getState()).toEqual({ open: false, result: { phase: "ready", books } });
    expect(appearances).toHaveBeenCalledTimes(1);
  });

  it("tras un error, reabrir lo enseña sin pedir; «Reintentar» sí pide", async () => {
    const { appearances, store } = setup();
    appearances.mockResolvedValueOnce(fail);
    store.toggle();
    await settle();
    store.toggle();
    store.toggle();
    expect(store.getState().result).toEqual({ phase: "error", error: fail.error });
    expect(appearances).toHaveBeenCalledTimes(1);
    const retried = store.retry();
    expect(store.getState().result).toEqual({ phase: "loading" });
    await retried;
    expect(store.getState().result).toEqual({ phase: "ready", books });
    expect(appearances).toHaveBeenCalledTimes(2);
  });

  it("al volver a cargarlas se quedan las que se ven, y una respuesta vieja se descarta", async () => {
    const { appearances, store } = setup();
    await store.load();
    let answer!: (value: typeof ok) => void;
    appearances.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const old = store.load();
    expect(store.getState().result.phase).toBe("ready");
    appearances.mockResolvedValueOnce(fail);
    await store.load();
    answer(ok);
    await old;
    expect(store.getState().result.phase).toBe("error");
  });

  it("avisa a quien escucha hasta que deja de hacerlo", async () => {
    const { store } = setup();
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.toggle();
    await settle();
    const calls = listener.mock.calls.length;
    expect(calls).toBeGreaterThan(0);
    stop();
    store.toggle();
    expect(listener).toHaveBeenCalledTimes(calls);
  });
});
