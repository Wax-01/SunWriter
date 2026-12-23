import { describe, expect, it, vi } from "vitest";
import type { DocNode } from "@/server/manuscript/content";
import type { ManuscriptApi } from "@/lib/manuscript/client";
import { firstDifference, hasUnsupportedContent, prepareOverwrite, sameDocument, saveAsNewScene, type CopyProgress } from "./conflict";

const p = (text: string, marks?: DocNode["marks"]): DocNode => ({ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

describe("sameDocument", () => {
  it("no importa el orden de las claves (jsonb lo cambia)", () => {
    const fromServer = { content: [{ content: [{ text: "a", type: "text" }], type: "paragraph" }], type: "doc" } as DocNode;
    expect(sameDocument(doc(p("a")), fromServer)).toBe(true);
  });
  it("una escena vacía es igual a un párrafo vacío", () => {
    expect(sameDocument(doc(), doc({ type: "paragraph" }))).toBe(true);
  });
  it("distingue el texto y el formato", () => {
    expect(sameDocument(doc(p("a")), doc(p("b")))).toBe(false);
    expect(sameDocument(doc(p("a")), doc(p("a", [{ type: "bold" }])))).toBe(false);
  });
});

describe("firstDifference", () => {
  it("da el bloque y cuántos caracteres coinciden", () => {
    expect(firstDifference(doc(p("igual"), p("casa azul")), doc(p("igual"), p("casa roja")))).toEqual({ block: 1, offset: 5 });
  });
  it("un bloque de más cuenta como diferencia", () => {
    expect(firstDifference(doc(p("a")), doc(p("a"), p("b")))).toEqual({ block: 1, offset: 0 });
  });
  it("iguales: -1", () => {
    expect(firstDifference(doc(p("a")), doc(p("a")))).toEqual({ block: -1, offset: 0 });
  });
});

describe("hasUnsupportedContent", () => {
  it("admite párrafos, negrita, cursiva y separador", () => {
    expect(hasUnsupportedContent(doc(p("a", [{ type: "bold" }, { type: "italic" }]), { type: "horizontalRule" }, { type: "paragraph" }))).toBe(false);
    expect(hasUnsupportedContent(doc())).toBe(false);
  });
  it("marca lo que el editor descartaría", () => {
    const cases: DocNode[] = [
      doc({ type: "paragraph", content: [{ type: "mention", attrs: { id: "x", label: "Ana" } }] }),
      doc({ type: "heading", content: [{ type: "text", text: "a" }] }),
      doc({ type: "paragraph", content: [{ type: "hardBreak" }] }),
      doc(p("a", [{ type: "link" }])),
      doc({ type: "paragraph", attrs: { textAlign: "center" } }),
      doc({ type: "text", text: "suelto" }),
    ];
    for (const c of cases) expect(hasUnsupportedContent(c), JSON.stringify(c)).toBe(true);
  });
});

const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (code: string) => ({ ok: false as const, error: { status: 409, code } });

function api() {
  return {
    createScene: vi.fn().mockResolvedValue(ok({ id: "nueva", version: 1 })),
    saveContent: vi.fn().mockResolvedValue(ok({ version: 2 })),
    getScene: vi.fn().mockResolvedValue(ok({ version: 2, content: doc(p("mío")) })),
    moveScene: vi.fn().mockResolvedValue(ok({ id: "nueva" })),
    createVersion: vi.fn().mockResolvedValue(ok({ id: "v" })),
  };
}
const asApi = (a: ReturnType<typeof api>) => a as unknown as ManuscriptApi;
const input = { chapterId: "c", title: "Copia", content: doc(p("mío")), originalId: "o", nextId: "n" };

describe("guardar la mía como escena nueva", () => {
  it("crea, guarda y la deja debajo de la original", async () => {
    const a = api();
    expect(await saveAsNewScene(asApi(a), input, {})).toEqual({ ok: true, sceneId: "nueva", moved: true });
    expect(a.saveContent).toHaveBeenCalledWith("nueva", input.content, 1);
    expect(a.moveScene).toHaveBeenCalledWith("nueva", { afterId: "o", beforeId: "n" });
  });

  it("si falla al guardar, reintentar usa la misma escena", async () => {
    const a = api();
    a.saveContent.mockResolvedValueOnce(fail("network"));
    const progress: CopyProgress = {};
    expect((await saveAsNewScene(asApi(a), input, progress)).ok).toBe(false);
    expect((await saveAsNewScene(asApi(a), input, progress)).ok).toBe(true);
    expect(a.createScene).toHaveBeenCalledTimes(1);
  });

  it("si un intento anterior ya guardó, no insiste", async () => {
    const a = api();
    a.saveContent.mockResolvedValueOnce(fail("version_conflict"));
    expect((await saveAsNewScene(asApi(a), input, {})).ok).toBe(true);
    expect(a.saveContent).toHaveBeenCalledTimes(1);
  });

  it("anuncia el avance en cuanto crea la escena, para guardarlo con la copia local", async () => {
    const a = api();
    a.saveContent.mockResolvedValueOnce(fail("network"));
    const progress: CopyProgress = {};
    const stored: CopyProgress[] = [];
    await saveAsNewScene(asApi(a), input, progress, async () => void stored.push({ ...progress }));
    expect(stored).toEqual([{ sceneId: "nueva", version: 1 }]);
    // Tras recargar, solo queda lo guardado: se usa la misma escena, todavía vacía.
    a.getScene.mockResolvedValueOnce(ok({ version: 1, content: doc() }));
    expect((await saveAsNewScene(asApi(a), input, { ...stored[0] })).ok).toBe(true);
    expect(a.createScene).toHaveBeenCalledTimes(1);
  });

  it("si la escena creada ya no existe, o tiene otro texto, crea otra", async () => {
    const gone = { ok: false as const, error: { status: 404, code: "not_found" } };
    for (const answer of [gone, ok({ version: 3, content: doc(p("otra cosa")) })]) {
      const a = api();
      a.getScene.mockResolvedValueOnce(answer);
      expect(await saveAsNewScene(asApi(a), input, { sceneId: "antigua", saved: true })).toMatchObject({ sceneId: "nueva" });
      expect(a.createScene).toHaveBeenCalledTimes(1);
      expect(a.saveContent).toHaveBeenCalledExactlyOnceWith("nueva", input.content, 1);
    }
  });

  it("si solo falla el movimiento, avisa que quedó al final", async () => {
    const a = api();
    a.moveScene.mockResolvedValue(fail("stale_move"));
    expect(await saveAsNewScene(asApi(a), input, {})).toEqual({ ok: true, sceneId: "nueva", moved: false });
  });

  it("si la original era la última, no hace falta mover", async () => {
    const a = api();
    await saveAsNewScene(asApi(a), { ...input, nextId: null }, {});
    expect(a.moveScene).not.toHaveBeenCalled();
  });
});

describe("quedarme con la mía", () => {
  it("si la versión cambió desde la mostrada, devuelve el texto nuevo sin copiar ni escribir", async () => {
    const a = api();
    a.getScene.mockResolvedValue(ok({ version: 7, content: doc(p("más nuevo")) }));
    expect(await prepareOverwrite(asApi(a), "o", 2)).toEqual({ ok: false, changed: { version: 7, content: doc(p("más nuevo")) } });
    expect(a.createVersion).not.toHaveBeenCalled();
  });
  it("copia al historial antes de dar la versión sobre la que escribir", async () => {
    const a = api();
    expect(await prepareOverwrite(asApi(a), "o", 2)).toEqual({ ok: true, version: 2 });
    expect(a.createVersion).toHaveBeenCalledWith("o");
  });
  it("si no se pudo copiar, no hay versión sobre la que escribir", async () => {
    const a = api();
    a.createVersion.mockResolvedValue(fail("network"));
    expect((await prepareOverwrite(asApi(a), "o", 2)).ok).toBe(false);
  });
});
