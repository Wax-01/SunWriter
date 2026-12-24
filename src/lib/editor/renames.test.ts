import { describe, expect, it } from "vitest";
import type { Outline } from "@/lib/manuscript/client";
import {
  NO_FAILED_RENAMES, NO_PENDING_TITLES, settled, withFailure, withoutFailure, withPending, withTitles, type FailedRename,
} from "./renames";

const failure = (id: string, title: string): FailedRename => ({ kind: "scene", id, title, message: `falló ${title}` });

const outline = (title: string) =>
  ({ project: { id: "p" }, chapters: [{ id: "c", title: "Cap", scenes: [{ id: "s", title }, { id: "t", title: "Otra" }] }] }) as unknown as Outline;
const titles = (o: Outline) => o.chapters.flatMap((c) => [c.title, ...c.scenes.map((s) => s.title)]);
const scene = (title: string, turn: number) => ({ kind: "scene" as const, title, turn });

describe("títulos en camino", () => {
  it("se ven de inmediato y una recarga con el título viejo no los pisa", () => {
    const pending = withPending(NO_PENDING_TITLES, "s", scene("Nuevo", 1));
    expect(titles(withTitles(outline(""), pending))).toEqual(["Cap", "Nuevo", "Otra"]);
    expect(titles(withTitles(outline(""), withPending(pending, "c", { kind: "chapter", title: "Uno", turn: 2 })))).toEqual(["Uno", "Nuevo", "Otra"]);
  });

  it("al fallar vuelve a verse el confirmado", () => {
    const pending = withPending(NO_PENDING_TITLES, "s", scene("Nuevo", 1));
    expect(titles(withTitles(outline("Antes"), settled(pending, "s", 1)))).toEqual(["Cap", "Antes", "Otra"]);
  });

  it("con dos seguidos, que termine el primero no quita el segundo", () => {
    const both = withPending(withPending(NO_PENDING_TITLES, "s", scene("Uno", 1)), "s", scene("Dos", 2));
    expect(settled(both, "s", 1)).toBe(both);
    expect(settled(both, "s", 2).size).toBe(0);
  });

  it("sin ninguno, la estructura es la misma", () => {
    const book = outline("Antes");
    expect(withTitles(book, NO_PENDING_TITLES)).toBe(book);
  });
});

describe("títulos que no se pudieron guardar", () => {
  it("conserva los dos cuando fallan dos seguidos", () => {
    const both = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("b", "Dos"));
    expect([...both.values()].map((f) => f.title)).toEqual(["Uno", "Dos"]);
  });

  it("de la misma fila queda solo el último título", () => {
    const again = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("a", "Uno bis"));
    expect([...again.values()].map((f) => f.title)).toEqual(["Uno bis"]);
  });

  it("quitar uno no toca los demás ni el mapa anterior", () => {
    const both = withFailure(withFailure(NO_FAILED_RENAMES, failure("a", "Uno")), failure("b", "Dos"));
    expect([...withoutFailure(both, "a").keys()]).toEqual(["b"]);
    expect(both.size).toBe(2);
    expect(withoutFailure(both, "otra")).toBe(both);
    expect(NO_FAILED_RENAMES.size).toBe(0);
  });
});
