import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ApiResult } from "@/lib/api/client";
import type { SavedContent, Scene } from "@/lib/manuscript/client";
import type { DocNode } from "@/server/manuscript/content";
import {
  clearDrafts, createSaverRegistry, createSceneSaver, DRAFT_DELAY, RETRY_DELAYS, SAVE_DELAY, SAVE_MAX_WAIT, savePendingForLogout,
  type SaverDeps,
} from "./autosave";
import { createMemoryDraftStore, decideRecovery, DRAFT_TIMEOUT, draftKey, TIMED_OUT, within, type Draft, type DraftStore } from "./drafts";

const doc = (text: string): DocNode => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data });
const fail = <T>(status: number, code: string, extra: object = {}): ApiResult<T> => ({ ok: false, error: { status, code, ...extra } });
const saved = (version: number, ignoredMentions: string[] = []) =>
  ok<SavedContent>({ version, wordCount: 1, updatedAt: "2026-12-22T00:00:00.000Z", ignoredMentions });
const scene = (content: DocNode, version: number) => ok({ content, version, word_count: 1 } as Scene);

function setup(online = { value: true }) {
  const api = { saveContent: vi.fn<SaverDeps["api"]["saveContent"]>(), getScene: vi.fn<SaverDeps["api"]["getScene"]>() };
  api.saveContent.mockResolvedValue(saved(2));
  const drafts = createMemoryDraftStore();
  const onSaved = vi.fn();
  const deps: SaverDeps = { userId: "u1", tabId: "t1", api, drafts, isOnline: () => online.value, onSaved };
  const saver = createSceneSaver(deps, "s1", 1);
  const type = (text: string) => saver.change(() => doc(text));
  const stored = () => drafts.listForUser("u1");
  return { api, drafts, deps, saver, type, stored, onSaved, online };
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe("ritmo del autoguardado", () => {
  it("abrir no es editar: sin cambios no guarda ni copia", async () => {
    const { api, saver, stored } = setup();
    await saver.flush();
    await wait(SAVE_MAX_WAIT * 2);
    expect(api.saveContent).not.toHaveBeenCalled();
    expect(await stored()).toEqual([]);
  });

  it("guarda tras una pausa y no antes", async () => {
    const { api, saver, type, onSaved } = setup();
    type("Hola");
    expect(saver.getState()).toMatchObject({ status: "pending", dirty: true });
    await wait(SAVE_DELAY - 1);
    expect(api.saveContent).not.toHaveBeenCalled();
    await wait(1);
    expect(api.saveContent).toHaveBeenCalledExactlyOnceWith("s1", doc("Hola"), 1);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
    expect(onSaved).toHaveBeenCalledWith("s1", { version: 2, wordCount: 1, ignoredMentions: [] });
  });

  it("si no se para de escribir, guarda como mucho cada 10 s", async () => {
    const { api, type } = setup();
    for (let t = 0; t < SAVE_MAX_WAIT; t += 500) {
      type(`texto ${t}`);
      await wait(500);
    }
    expect(api.saveContent).toHaveBeenCalledTimes(1);
  });

  it("un guardado a la vez: escribir mientras se envía provoca otro después, sobre la versión nueva", async () => {
    const { api, saver, type } = setup();
    let answer!: (r: ApiResult<SavedContent>) => void;
    api.saveContent.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    type("uno");
    await wait(SAVE_DELAY);
    type("dos");
    await wait(SAVE_MAX_WAIT);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    api.saveContent.mockResolvedValueOnce(saved(3));
    answer(saved(2));
    await wait(SAVE_DELAY);
    expect(api.saveContent).toHaveBeenNthCalledWith(2, "s1", doc("dos"), 2);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("flush guarda ya (cambio de escena, pestaña oculta)", async () => {
    const { api, saver, type } = setup();
    type("Hola");
    await saver.flush();
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    await wait(SAVE_MAX_WAIT);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
  });
});

describe("menciones", () => {
  const mentioning = (label: string): DocNode => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: "x", label } }] }],
  });

  it("entrega las que el servidor ignoró", async () => {
    const { api, saver, type, onSaved } = setup();
    api.saveContent.mockResolvedValueOnce(saved(2, ["abc"]));
    type("Hola");
    await saver.flush();
    expect(onSaved).toHaveBeenCalledWith("s1", { version: 2, wordCount: 1, ignoredMentions: ["abc"] });
  });

  it("si el servidor solo difiere en el nombre de una mención, no hay conflicto", async () => {
    const { api, saver } = setup();
    api.saveContent.mockResolvedValueOnce(fail(409, "version_conflict"));
    api.getScene.mockResolvedValueOnce(scene(mentioning("Ana María"), 2));
    saver.change(() => mentioning("Ana"));
    await saver.flush();
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false, conflict: null });
  });

  it("una copia local que solo cambia el nombre no se recupera ni choca: ya está en el servidor", () => {
    const draft: Draft = { key: "k", userId: "u1", sceneId: "s1", tabId: "t0", baseVersion: 1, content: mentioning("Ana"), updatedAt: 1 };
    expect(decideRecovery([draft], { content: mentioning("Ana María"), version: 3 })).toEqual({ action: "none", obsolete: [draft] });
  });
});

describe("copia local", () => {
  it("se escribe poco después de cada cambio y se borra cuando el servidor confirma", async () => {
    const { type, stored } = setup();
    type("Hola");
    await wait(DRAFT_DELAY);
    expect(await stored()).toMatchObject([{ key: draftKey("u1", "s1", "t1"), baseVersion: 1, content: doc("Hola") }]);
    await wait(SAVE_DELAY);
    expect(await stored()).toEqual([]);
  });

  it("no se borra si hay texto más nuevo que el confirmado, y pasa a la versión nueva", async () => {
    const { api, type, stored } = setup();
    let answer!: (r: ApiResult<SavedContent>) => void;
    api.saveContent.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    type("uno");
    await wait(SAVE_DELAY);
    type("dos");
    answer(saved(2));
    await wait(0);
    expect(await stored()).toMatchObject([{ baseVersion: 2, content: doc("dos") }]);
  });

  it("mientras se envía guarda también lo enviado, por si se pierde la respuesta", async () => {
    const { api, type, stored } = setup();
    api.saveContent.mockImplementationOnce(() => new Promise(() => {}));
    type("uno");
    await wait(SAVE_DELAY);
    expect(await stored()).toMatchObject([{ baseVersion: 1, sentContent: doc("uno") }]);
  });
});

describe("fallos", () => {
  it("sin red reintenta cada vez más espaciado y conserva la copia", async () => {
    const { api, saver, type, stored } = setup();
    api.saveContent.mockResolvedValue(fail(0, "network"));
    type("Hola");
    await wait(SAVE_DELAY);
    expect(saver.getState()).toMatchObject({ status: "offline", dirty: true });
    let calls = 1;
    for (const delay of [...RETRY_DELAYS, RETRY_DELAYS.at(-1)!]) {
      await wait(delay - 1);
      expect(api.saveContent).toHaveBeenCalledTimes(calls);
      await wait(1);
      expect(api.saveContent).toHaveBeenCalledTimes(++calls);
    }
    expect(await stored()).toHaveLength(1);
  });

  it("seguir escribiendo no adelanta el reintento", async () => {
    const { api, type } = setup();
    api.saveContent.mockResolvedValue(fail(500, "internal"));
    type("a");
    await wait(SAVE_DELAY);
    await wait(RETRY_DELAYS[0]);
    type("ab");
    await wait(SAVE_DELAY);
    expect(api.saveContent).toHaveBeenCalledTimes(2);
  });

  it("sin conexión no envía; al volver, guarda", async () => {
    const online = { value: false };
    const { api, saver, type, stored } = setup(online);
    saver.setOnline(false);
    type("Hola");
    await wait(SAVE_MAX_WAIT);
    expect(api.saveContent).not.toHaveBeenCalled();
    expect(saver.getState().status).toBe("offline");
    expect(await stored()).toHaveLength(1);
    online.value = true;
    saver.setOnline(true);
    await wait(0);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("409 con el texto distinto es un conflicto: no sobrescribe, conserva la copia y deja de enviar", async () => {
    const { api, saver, type, stored } = setup();
    api.saveContent.mockResolvedValue(fail(409, "version_conflict"));
    api.getScene.mockResolvedValue(scene(doc("otro"), 5));
    type("mío");
    await wait(SAVE_DELAY);
    expect(saver.getState()).toMatchObject({ status: "conflict", dirty: true, conflict: { version: 5, content: doc("otro") } });
    type("mío más");
    await wait(SAVE_MAX_WAIT);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    expect(await stored()).toMatchObject([{ baseVersion: 1, content: doc("mío más") }]);
  });

  it("409 porque se perdió la respuesta de este guardado: adopta la versión y sigue", async () => {
    const { api, saver, type, stored, onSaved } = setup();
    api.saveContent.mockResolvedValue(fail(409, "version_conflict"));
    api.getScene.mockResolvedValue(scene(doc("Hola"), 2));
    type("Hola");
    await wait(SAVE_DELAY);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false, conflict: null });
    expect(saver.version()).toBe(2);
    expect(await stored()).toEqual([]);
    // Al leer la escena no constan las menciones ignoradas: quien escucha tiene que mirar la lista.
    expect(onSaved).toHaveBeenCalledWith("s1", { version: 2, wordCount: 1, ignoredMentions: undefined });
  });

  it("409 porque se perdió la respuesta de un envío anterior: reenvía lo nuevo sobre esa versión", async () => {
    const { api, saver, type } = setup();
    api.saveContent.mockResolvedValueOnce(fail(0, "network")).mockResolvedValueOnce(fail(409, "version_conflict")).mockResolvedValue(saved(3));
    api.getScene.mockResolvedValue(scene(doc("uno"), 2));
    type("uno");
    await wait(SAVE_DELAY);
    type("uno dos");
    await wait(RETRY_DELAYS[0]);
    expect(api.saveContent).toHaveBeenLastCalledWith("s1", doc("uno dos"), 2);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("401 y 404 conservan el texto y no reintentan solos", async () => {
    for (const [status, code, expected] of [[401, "unauthenticated", "unauthenticated"], [404, "not_found", "gone"]] as const) {
      const { api, saver, type, stored } = setup();
      api.saveContent.mockResolvedValue(fail(status, code));
      type("Hola");
      await wait(SAVE_DELAY);
      await wait(SAVE_MAX_WAIT * 3);
      expect(saver.getState()).toMatchObject({ status: expected, dirty: true });
      expect(api.saveContent).toHaveBeenCalledTimes(1);
      expect(await stored()).toHaveLength(1);
    }
  });

  it("tras restaurar la escena borrada, retry guarda", async () => {
    const { api, saver, type } = setup();
    api.saveContent.mockResolvedValueOnce(fail(404, "not_found"));
    type("Hola");
    await wait(SAVE_DELAY);
    await saver.retry();
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("413 e invalid_document no se reintentan hasta que cambie el texto", async () => {
    for (const [status, code] of [[413, "payload_too_large"], [400, "invalid_document"]] as const) {
      const { api, saver, type } = setup();
      api.saveContent.mockResolvedValueOnce(fail(status, code));
      type("enorme");
      await wait(SAVE_DELAY);
      await saver.flush();
      await wait(SAVE_MAX_WAIT * 3);
      expect(saver.getState().status).toBe("rejected");
      expect(api.saveContent).toHaveBeenCalledTimes(1);
      type("corto");
      await wait(SAVE_DELAY);
      expect(saver.getState().status).toBe("saved");
    }
  });

  it("respeta Retry-After", async () => {
    const { api, type } = setup();
    api.saveContent.mockResolvedValueOnce(fail(429, "rate_limited", { retryAfterSeconds: 60 }));
    type("a");
    await wait(SAVE_DELAY + 59_000);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    await wait(1000);
    expect(api.saveContent).toHaveBeenCalledTimes(2);
  });
});

/** Un almacén que no responde hasta `release`, y que aplica lo pedido en orden, como IndexedDB. */
function blockedStore() {
  const inner = createMemoryDraftStore();
  let release!: () => void;
  let tail = new Promise<void>((resolve) => (release = resolve));
  const inTurn = <T>(run: () => Promise<T>) => {
    const result = tail.then(run);
    tail = result.then(() => {});
    return result;
  };
  const store: DraftStore = {
    put: (draft) => inTurn(() => inner.put(draft)),
    remove: (key) => inTurn(() => inner.remove(key)),
    listForUser: (userId) => inTurn(() => inner.listForUser(userId)),
  };
  return { inner, store, release };
}

describe("copia local que no responde", () => {
  function blocked() {
    const base = setup();
    const { inner, store, release } = blockedStore();
    const saver = createSceneSaver({ ...base.deps, drafts: store }, "s1", 1);
    const type = (text: string) => saver.change(() => doc(text));
    return { ...base, saver, type, inner, store, release };
  }

  it("el guardado en el servidor no espera a la copia", async () => {
    const { api, saver, type } = blocked();
    type("Hola");
    await wait(SAVE_DELAY);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("una copia atrasada no reaparece después de la confirmación", async () => {
    const { type, inner, release } = blocked();
    type("Hola");
    await wait(SAVE_DELAY);
    release();
    await wait(0);
    expect(await inner.listForUser("u1")).toEqual([]);
  });

  it("el borrado atrasado de una confirmación no se lleva una copia más nueva", async () => {
    const { api, type, inner, release } = blocked();
    type("uno");
    await wait(SAVE_DELAY);
    api.saveContent.mockResolvedValue(fail(0, "network"));
    type("dos");
    await wait(SAVE_DELAY);
    release();
    await wait(0);
    expect(await inner.listForUser("u1")).toMatchObject([{ content: doc("dos"), baseVersion: 2 }]);
  });

  it("escribir la copia deja de esperar pasado el límite y avisa de que no consta", async () => {
    const { saver, type } = blocked();
    type("Hola");
    const written = saver.flushDraft();
    await wait(DRAFT_TIMEOUT);
    expect(await written).toBe(false);
  });

  it("al cerrar sesión, no leer las copias no cuenta como que no hay, ni como borradas", async () => {
    const { api, store } = blocked();
    const count = savePendingForLogout({ userId: "u1", tabId: "t1", registry: null, api, drafts: store, liveTabs: new Set() });
    const cleared = clearDrafts(store, "u1");
    await wait(DRAFT_TIMEOUT);
    expect(await count).toEqual({ unsaved: 0, unread: true });
    expect(await cleared).toBe(false);
  });

  it("within devuelve la marca de tiempo agotado y no cancela la operación", async () => {
    const { store, release } = blocked();
    const listing = store.listForUser("u1");
    const limited = within(listing);
    await wait(DRAFT_TIMEOUT);
    expect(await limited).toBe(TIMED_OUT);
    release();
    expect(await listing).toEqual([]);
  });
});

describe("abrir una escena con una lectura atrasada", () => {
  it("usa el autoguardado si confirmó una versión posterior a la leída", async () => {
    const { deps } = setup();
    const registry = createSaverRegistry(deps);
    const saver = registry.create("s1", 1);
    expect(registry.newerThan("s1", 1)).toBeNull();
    saver.change(() => doc("TARDE"));
    expect(registry.newerThan("s1", 1)).toBe(saver);
    await saver.flush(); // confirmado como versión 2 mientras la lectura de la 1 venía en camino
    expect(registry.newerThan("s1", 1)).toBe(saver);
    expect(saver.content()).toEqual(doc("TARDE"));
    expect(registry.newerThan("s1", 2)).toBeNull();
  });
});

describe("respuesta que no dice si se guardó", () => {
  it.each([
    ["un 502", 502, "unknown"],
    ["un 500", 500, "internal"],
    ["una respuesta ilegible", 200, "unknown"],
  ])("%s tras guardar no acaba en conflicto", async (_, status, code) => {
    const { api, saver, type } = setup();
    api.saveContent.mockResolvedValueOnce(fail(status, code)).mockResolvedValueOnce(fail(409, "version_conflict")).mockResolvedValue(saved(3));
    api.getScene.mockResolvedValue(scene(doc("uno"), 2));
    type("uno");
    await wait(SAVE_DELAY);
    type("uno dos");
    await wait(RETRY_DELAYS[0]);
    expect(api.saveContent).toHaveBeenLastCalledWith("s1", doc("uno dos"), 2);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false });
  });

  it("un 4xx no guardó: si el servidor tiene otra cosa, es conflicto", async () => {
    const { api, saver, type } = setup();
    api.saveContent.mockResolvedValueOnce(fail(429, "rate_limited")).mockResolvedValue(fail(409, "version_conflict"));
    api.getScene.mockResolvedValue(scene(doc("uno"), 2));
    type("uno");
    await wait(SAVE_DELAY);
    type("uno dos");
    await wait(RETRY_DELAYS[0]);
    expect(saver.getState().status).toBe("conflict");
  });
});

describe("conflicto", () => {
  it("abrir en conflicto no envía y la copia conserva su versión de origen", async () => {
    const { api, saver, stored } = setup();
    await saver.openConflict(doc("mío"), 1, { content: doc("otro"), version: 4 });
    await wait(SAVE_MAX_WAIT);
    expect(api.saveContent).not.toHaveBeenCalled();
    expect(await stored()).toMatchObject([{ baseVersion: 1, content: doc("mío") }]);
  });

  it("«quedarme con la mía» escribe encima de la versión leída; si volvió a cambiar, es otra vez conflicto", async () => {
    const { api, saver } = setup();
    await saver.openConflict(doc("mío"), 1, { content: doc("otro"), version: 4 });
    api.saveContent.mockResolvedValueOnce(fail(409, "version_conflict"));
    api.getScene.mockResolvedValue(scene(doc("un tercero"), 5));
    await saver.overwrite(4);
    expect(api.saveContent).toHaveBeenLastCalledWith("s1", doc("mío"), 4);
    expect(saver.getState().status).toBe("conflict");
    api.saveContent.mockResolvedValueOnce(saved(6));
    await saver.overwrite(5);
    expect(saver.getState()).toMatchObject({ status: "saved", dirty: false, conflict: null });
  });
});

describe("cierre de sesión", () => {
  const draft = (sceneId: string, tabId: string, baseVersion: number, text: string): Draft => ({
    key: draftKey("u1", sceneId, tabId), userId: "u1", sceneId, tabId, baseVersion, content: doc(text), updatedAt: 1,
  });

  it("guarda lo pendiente y cuenta solo lo que no se pudo", async () => {
    const { api, drafts, deps } = setup();
    const registry = createSaverRegistry(deps);
    registry.create("s1", 1).change(() => doc("a"));
    await drafts.put(draft("s2", "cerrada", 3, "encaja"));
    await drafts.put(draft("s3", "cerrada", 1, "vieja"));
    await drafts.put(draft("s4", "abierta", 3, "de otra pestaña"));
    api.getScene.mockResolvedValue(scene(doc("del servidor"), 3));
    const count = await savePendingForLogout({
      userId: "u1", tabId: "t1", registry, api, drafts, liveTabs: new Set(["t1", "abierta"]),
    });
    expect(count).toEqual({ unsaved: 2, unread: false });
    expect(api.saveContent).toHaveBeenCalledWith("s1", doc("a"), 1);
    expect(api.saveContent).toHaveBeenCalledWith("s2", doc("encaja"), 3);
    expect((await drafts.listForUser("u1")).map((d) => d.sceneId).sort()).toEqual(["s3", "s4"]);
  });

  it("borra las copias de la cuenta y no las de otra", async () => {
    const { drafts } = setup();
    await drafts.put(draft("s1", "a", 1, "x"));
    await drafts.put({ ...draft("s1", "a", 1, "y"), key: "u2|s1|a", userId: "u2" });
    await clearDrafts(drafts, "u1");
    expect(await drafts.listForUser("u1")).toEqual([]);
    expect(await drafts.listForUser("u2")).toHaveLength(1);
  });
});

describe("guardar lo escrito hasta ahora (antes de exportar)", () => {
  it("guarda lo anotado; lo que se escribe mientras tanto ni se espera ni lo hace fallar", async () => {
    const { api, saver, type } = setup();
    let answer!: (r: ApiResult<SavedContent>) => void;
    api.saveContent.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    type("uno");
    const save = saver.upToNow();
    const result = save();
    type("dos");
    answer(saved(2));
    expect(await result).toBe(true);
    expect(api.saveContent).toHaveBeenCalledTimes(1);
    expect(saver.getState().dirty).toBe(true);
  });

  it("con un envío anterior en camino, manda también lo anotado", async () => {
    const { api, saver, type } = setup();
    let answer!: (r: ApiResult<SavedContent>) => void;
    api.saveContent.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    type("uno");
    await wait(SAVE_DELAY);
    type("dos");
    const result = saver.upToNow()();
    api.saveContent.mockResolvedValueOnce(saved(3));
    answer(saved(2));
    expect(await result).toBe(true);
    expect(api.saveContent).toHaveBeenNthCalledWith(2, "s1", doc("dos"), 2);
  });

  it("dice false si no se pudo, y true si no había nada pendiente", async () => {
    const { api, saver, type } = setup();
    expect(await saver.upToNow()()).toBe(true);
    api.saveContent.mockResolvedValue(fail(0, "network"));
    type("uno");
    expect(await saver.upToNow()()).toBe(false);
  });
});
