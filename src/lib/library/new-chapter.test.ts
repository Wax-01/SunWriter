import { describe, expect, it, vi } from "vitest";
import { createChapterWithScene, createFirstScene, missingChapterText } from "./new-chapter";

const ok = (data: object) => ({ ok: true, data });
const rejected = { status: 400, code: "invalid_input" };
const network = { status: 0, code: "network" };
const fail = (error: object) => ({ ok: false, error });

const api = (chapter: unknown, ...scenes: unknown[]) => {
  const createScene = vi.fn();
  for (const scene of scenes) createScene.mockResolvedValueOnce(scene);
  return { createChapter: vi.fn().mockResolvedValue(chapter), createScene, updateProject: vi.fn().mockResolvedValue(ok({})) };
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

  it("guarda antes en el libro lo elegido y crea el capítulo con su título y su descripción", async () => {
    const fake = api(ok({ id: "c1" }), ok({ id: "s1" }));
    await createChapterWithScene(fake, "p1", { numbering: "roman", title: "El faro", description: "Llega", dontAskAgain: true });
    expect(fake.updateProject).toHaveBeenCalledWith("p1", { chapterNumbering: "roman", askChapterDescription: false });
    expect(fake.createChapter).toHaveBeenCalledWith("p1", "Llega", "El faro");
  });

  it("sin nada que guardar en el libro, no lo toca; si no se puede guardar, no crea el capítulo", async () => {
    const quiet = api(ok({ id: "c1" }), ok({ id: "s1" }));
    await createChapterWithScene(quiet, "p1", { description: "", dontAskAgain: false });
    expect(quiet.updateProject).not.toHaveBeenCalled();

    const broken = api(ok({ id: "c1" }));
    broken.updateProject.mockResolvedValue(fail(rejected));
    expect(await createChapterWithScene(broken, "p1", { numbering: "none", description: "", dontAskAgain: false }))
      .toEqual({ kind: "not_created", error: rejected });
    expect(broken.createChapter).not.toHaveBeenCalled();
  });

  it("el modo sin escenas va en el mismo cambio que lo elegido, haya ventana o no", async () => {
    const fake = api(ok({ id: "c1" }), ok({ id: "s1" }), ok({ id: "s2" }));
    await createChapterWithScene(fake, "p1", { numbering: "roman", description: "", dontAskAgain: false }, { withoutScenes: true });
    expect(fake.updateProject).toHaveBeenLastCalledWith("p1", { chapterNumbering: "roman", withoutScenes: true });
    await createChapterWithScene(fake, "p1", undefined, { withoutScenes: true });
    expect(fake.updateProject).toHaveBeenLastCalledWith("p1", { withoutScenes: true });
  });

  it("a un capítulo que ya existe solo se le pone lo que no tenga", () => {
    const written = { title: "El faro", description: "Llega", dontAskAgain: false };
    expect(missingChapterText({ title: "", description: "" }, written)).toEqual({ title: "El faro", description: "Llega" });
    expect(missingChapterText({ title: "Uno", description: "" }, written)).toEqual({ description: "Llega" });
    expect(missingChapterText({ title: "Uno", description: "Otra" }, written)).toBeNull();
    expect(missingChapterText({ title: "", description: "" }, { description: "", dontAskAgain: false })).toBeNull();
  });

  it("no se creó", async () => {
    const fake = api(fail(rejected));
    expect(await createChapterWithScene(fake, "p1")).toEqual({ kind: "not_created", error: rejected });
    expect(fake.createScene).not.toHaveBeenCalled();
  });

  it("avisa si lo elegido se guardó en el libro aunque el capítulo no se creara", async () => {
    const fake = api(fail(rejected));
    expect(await createChapterWithScene(fake, "p1", { numbering: "roman", description: "", dontAskAgain: false }))
      .toStrictEqual({ kind: "not_created", error: rejected, bookSaved: true });
    expect(await createChapterWithScene(fake, "p1", { description: "", dontAskAgain: false }))
      .toStrictEqual({ kind: "not_created", error: rejected });
  });

  it("no se sabe, en cualquiera de los dos pasos", async () => {
    expect(await createChapterWithScene(api(fail(network)), "p1")).toEqual({ kind: "unknown", error: network });
    expect(await createChapterWithScene(api(ok({ id: "c1" }), fail(network)), "p1")).toEqual({ kind: "unknown", error: network });
  });
});
