import { describe, expect, it } from "vitest";
import type { DocNode } from "@/server/manuscript/content";
import { createMemoryDraftStore, decideRecovery, draftKey, type Draft } from "./drafts";

const doc = (text: string): DocNode => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const draft = (patch: Partial<Draft> = {}): Draft => ({
  key: "k", userId: "u1", sceneId: "s1", tabId: "t1", baseVersion: 2, content: doc("local"), updatedAt: 1, ...patch,
});
const server = { content: doc("servidor"), version: 2 };

describe("claves de las copias", () => {
  it("separan por cuenta, escena y pestaña", () => {
    const keys = [draftKey("u1", "s1", "t1"), draftKey("u2", "s1", "t1"), draftKey("u1", "s2", "t1"), draftKey("u1", "s1", "t2")];
    expect(new Set(keys).size).toBe(4);
  });

  it("cada cuenta solo lista las suyas", async () => {
    const store = createMemoryDraftStore();
    await store.put(draft({ key: "a" }));
    await store.put(draft({ key: "b", userId: "u2" }));
    expect((await store.listForUser("u1")).map((d) => d.key)).toEqual(["a"]);
  });
});

describe("decideRecovery", () => {
  it("sin copias no hace nada", () => {
    expect(decideRecovery([], server)).toEqual({ action: "none", obsolete: [] });
  });

  it("una copia igual al servidor sobra", () => {
    const d = draft({ content: doc("servidor"), baseVersion: 1 });
    expect(decideRecovery([d], server)).toEqual({ action: "none", obsolete: [d] });
  });

  it("escrita sobre la misma versión, se recupera", () => {
    expect(decideRecovery([draft()], server).action).toBe("recover");
  });

  it("escrita sobre otra versión, es un conflicto", () => {
    expect(decideRecovery([draft({ baseVersion: 1 })], server).action).toBe("conflict");
  });

  it("si el servidor tiene lo que iba en camino, se recupera", () => {
    expect(decideRecovery([draft({ baseVersion: 1, sentContent: doc("servidor") })], server).action).toBe("recover");
  });

  it("atiende la más reciente y deja las otras", () => {
    const newest = draft({ key: "b", updatedAt: 5, content: doc("nueva") });
    const result = decideRecovery([draft({ key: "a" }), newest], server);
    expect(result).toMatchObject({ action: "recover", draft: newest, obsolete: [] });
  });
});
