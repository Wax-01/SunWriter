import { describe, expect, it } from "vitest";
import type { Outline, SceneMeta } from "@/lib/manuscript/client";
import { flatScenes, initialSceneId, neighborAfterDelete, patchScene } from "./outline";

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
