import { describe, expect, it, vi } from "vitest";
import { createChapterWithScene, createFirstScene } from "./new-chapter";

const ok = (data: object) => ({ ok: true, data });
const rejected = { status: 400, code: "invalid_input" };
const network = { status: 0, code: "network" };
const fail = (error: object) => ({ ok: false, error });

const api = (chapter: unknown, ...scenes: unknown[]) => {
  const createScene = vi.fn();
  for (const scene of scenes) createScene.mockResolvedValueOnce(scene);
  return { createChapter: vi.fn().mockResolvedValue(chapter), createScene };
};

describe("capítulo nuevo con su escena", () => {
  it("listo", async () => {
    const fake = api(ok({ id: "c1" }), ok({ id: "s1" }));
    expect(await createChapterWithScene(fake, "p1")).toEqual({ kind: "ready", sceneId: "s1" });
    expect(fake.createScene).toHaveBeenCalledWith("c1");
  });

  it("falta la escena, y reintentarla no crea otro capítulo", async () => {
    const fake = api(ok({ id: "c1" }), fail(rejected), ok({ id: "s1" }));
    expect(await createChapterWithScene(fake, "p1")).toEqual({ kind: "missing_scene", chapterId: "c1", error: rejected });
    expect(await createFirstScene(fake, "c1")).toEqual({ kind: "ready", sceneId: "s1" });
    expect(fake.createChapter).toHaveBeenCalledTimes(1);
  });

  it("no se creó", async () => {
    const fake = api(fail(rejected));
    expect(await createChapterWithScene(fake, "p1")).toEqual({ kind: "not_created", error: rejected });
    expect(fake.createScene).not.toHaveBeenCalled();
  });

  it("no se sabe, en cualquiera de los dos pasos", async () => {
    expect(await createChapterWithScene(api(fail(network)), "p1")).toEqual({ kind: "unknown", error: network });
    expect(await createChapterWithScene(api(ok({ id: "c1" }), fail(network)), "p1")).toEqual({ kind: "unknown", error: network });
  });
});
