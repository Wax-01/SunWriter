import { describe, expect, it } from "vitest";
import type { Outline, SceneMeta } from "@/lib/manuscript/client";
import { addScene, flatScenes, initialSceneId, neighborAfterDelete, patchScene } from "./outline";

const scene = (id: string, updated = "2026-12-01T00:00:00.000Z") => ({ id, updated_at: updated, word_count: 0 }) as SceneMeta;
const outline = (...chapters: SceneMeta[][]) =>
  ({ project: { id: "p" }, chapters: chapters.map((scenes, i) => ({ id: `c${i}`, scenes })) }) as unknown as Outline;

const book = outline([scene("a"), scene("b", "2026-12-05T00:00:00.000Z")], [], [scene("c")]);

describe("escena inicial", () => {
  it("es la editada más recientemente", () => {
    expect(initialSceneId(book)).toBe("b");
  });
  it("sin escenas no hay ninguna", () => {
    expect(initialSceneId(outline())).toBeNull();
    expect(initialSceneId(outline([]))).toBeNull();
  });
});

describe("vecina tras borrar", () => {
  it("la siguiente en orden de lectura, saltando capítulos vacíos", () => {
    expect(neighborAfterDelete(book, ["b"], "b")).toBe("c");
  });
  it("si era la última, la anterior", () => {
    expect(neighborAfterDelete(book, ["c"], "c")).toBe("b");
  });
  it("al borrar un capítulo, la primera que sobrevive", () => {
    expect(neighborAfterDelete(book, ["a", "b"], "a")).toBe("c");
  });
  it("si no queda ninguna, null", () => {
    expect(neighborAfterDelete(book, ["a", "b", "c"], "a")).toBeNull();
  });
});

describe("patchScene", () => {
  it("cambia solo esa escena", () => {
    const next = patchScene(book, "c", { word_count: 9 });
    expect(flatScenes(next).map((s) => s.word_count)).toEqual([0, 0, 9]);
    expect(next.chapters[0]).toBe(book.chapters[0]);
  });
});

describe("addScene", () => {
  const added = { ...scene("d"), chapter_id: "c1" };

  it("la añade al final de su capítulo sin tocar los demás", () => {
    const next = addScene(book, added);
    expect(flatScenes(next).map((s) => s.id)).toEqual(["a", "b", "d", "c"]);
    expect(next.chapters[0]).toBe(book.chapters[0]);
  });

  it("no la repite si la estructura ya la trae", () => {
    const next = addScene(book, added);
    expect(addScene(next, added)).toBe(next);
  });
});
