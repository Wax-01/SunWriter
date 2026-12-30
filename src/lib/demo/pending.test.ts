import { describe, expect, it } from "vitest";
import { createMemoryDraftStore, type Draft } from "../editor/drafts";
import {
  draftText, forgetDemo, pendingDemoText, rememberDemo, rememberDemoIfFree, rememberDemoSeparator, storedDemo,
  storedDemoSeparator,
} from "./pending";

const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

const draft = (userId: string, sceneId: string, text: string, updatedAt: number): Draft => ({
  key: `${userId}|${sceneId}`, userId, sceneId, tabId: "t", baseVersion: 1, updatedAt,
  content: { type: "doc", content: [paragraph(text)] },
});

function memoryStorage() {
  const map = new Map<string, string>();
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
  return () => storage;
}

describe("pendingDemoText", () => {
  it("reúne solo el texto de esa demo, del más reciente al más antiguo", async () => {
    const drafts = createMemoryDraftStore();
    await drafts.put(draft("demo", "a", "primero", 1));
    await drafts.put(draft("demo", "b", "segundo", 2));
    await drafts.put(draft("otra", "c", "ajeno", 3));
    expect(await pendingDemoText(drafts, "demo")).toEqual(["segundo", "primero"]);
  });

  it("si no se pueden leer las copias, no afirma que no hay", async () => {
    const drafts = { ...createMemoryDraftStore(), listForUser: () => Promise.reject(new Error("sin almacén")) };
    expect(await pendingDemoText(drafts, "demo")).toBeNull();
  });

  it("conserva párrafos, separadores y menciones", () => {
    expect(
      draftText({
        type: "doc",
        content: [
          paragraph("uno"),
          { type: "horizontalRule" },
          { type: "paragraph", content: [{ type: "text", text: "con " }, { type: "mention", attrs: { id: "1", label: "Ana" } }] },
          { type: "paragraph" },
        ],
      }),
    ).toBe("uno\n\n* * *\n\ncon Ana");
  });
});

describe("la demo recordada", () => {
  it("se guarda, se lee y solo se olvida si es la misma", () => {
    const storage = memoryStorage();
    rememberDemo(storage, "a");
    forgetDemo(storage, "b");
    expect(storedDemo(storage)).toBe("a");
    forgetDemo(storage, "a");
    expect(storedDemo(storage)).toBeNull();
  });

  it("no pisa una demo que aún tiene texto sin borrar, o que no se puede revisar", async () => {
    const storage = memoryStorage();
    const drafts = createMemoryDraftStore();
    await drafts.put(draft("a", "s", "sin guardar", 1));
    rememberDemo(storage, "a");
    await rememberDemoIfFree(storage, drafts, "b");
    expect(storedDemo(storage)).toBe("a");
    await rememberDemoIfFree(storage, { ...drafts, listForUser: () => Promise.reject(new Error("roto")) }, "b");
    expect(storedDemo(storage)).toBe("a");
  });

  it("la reemplaza cuando ya no le queda texto", async () => {
    const storage = memoryStorage();
    rememberDemo(storage, "a");
    await rememberDemoIfFree(storage, createMemoryDraftStore(), "b");
    expect(storedDemo(storage)).toBe("b");
  });

  it("recuerda su separador, lo usa en el texto y lo olvida con ella", async () => {
    const storage = memoryStorage();
    rememberDemo(storage, "a");
    expect(storedDemoSeparator(storage, "a")).toBe("* * *");
    rememberDemoSeparator(storage, "a", "~");
    expect(storedDemoSeparator(storage, "a")).toBe("~");

    const drafts = createMemoryDraftStore();
    await drafts.put({ ...draft("a", "s", "", 1), content: { type: "doc", content: [paragraph("uno"), { type: "horizontalRule" }] } });
    expect(await pendingDemoText(drafts, "a", storedDemoSeparator(storage, "a"))).toEqual(["uno\n\n~"]);

    forgetDemo(storage, "a");
    expect(storedDemoSeparator(storage, "a")).toBe("* * *");
    // Al recordar otra demo, el de la anterior se borra.
    rememberDemo(storage, "a");
    rememberDemoSeparator(storage, "a", "~");
    rememberDemo(storage, "b");
    expect(storedDemoSeparator(storage, "a")).toBe("* * *");
  });

  it("sin almacenamiento no falla", () => {
    const broken = () => {
      throw new Error("bloqueado");
    };
    rememberDemo(broken, "a");
    rememberDemoSeparator(broken, "a", "~");
    expect(storedDemoSeparator(broken, "a")).toBe("* * *");
    forgetDemo(broken, "a");
    expect(storedDemo(broken)).toBeNull();
  });
});
