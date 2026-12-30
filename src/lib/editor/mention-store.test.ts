import { describe, expect, it, vi } from "vitest";
import type { EntitiesApi, Entity } from "@/lib/entities/client";
import { createMentionStore } from "./mention-store";

const entity = (id: string, name: string): Entity => ({
  id, name, group_id: "g", type_id: null, project_id: "libro", series_id: null, extra: {}, surplus: [], version: 1,
});
const ok = <T>(data: T) => ({ ok: true as const, data });
const fail = (status: number, code: string) => ({ ok: false as const, error: { status, code } });

function setup(...listed: Entity[]) {
  const api = {
    list: vi.fn().mockResolvedValue(ok({ entities: listed })),
    listGroups: vi.fn().mockResolvedValue(ok({ groups: [] })),
    create: vi.fn().mockResolvedValue(ok(entity("nueva", "Nueva"))),
    get: vi.fn(),
  };
  return { api, store: createMentionStore(api as unknown as EntitiesApi, "libro") };
}

describe("cómo se ve una mención", () => {
  it("mientras carga, o si falla, el nombre guardado y sin marcarla", async () => {
    const { api, store } = setup();
    expect(store.lookup("a", "Ana")).toEqual({ name: "Ana", missing: false, highlighted: false });
    api.list.mockResolvedValueOnce(fail(0, "network"));
    expect(await store.reload()).toBe(false);
    expect(store.getState().status).toBe("error");
    expect(store.lookup("a", "Ana")).toEqual({ name: "Ana", missing: false, highlighted: false });
  });

  it("con la lista cargada, el nombre actual; la que no está se marca", async () => {
    const { store } = setup(entity("A", "Ana María"));
    await store.reload();
    expect(store.lookup("a", "Ana")).toEqual({ name: "Ana María", missing: false, highlighted: false });
    expect(store.lookup("b", "Bruno")).toEqual({ name: "Bruno", missing: true, highlighted: false });
  });

  it("la que el servidor no aceptó se marca hasta que la lista la traiga", async () => {
    const { api, store } = setup();
    api.list.mockResolvedValueOnce(fail(0, "network"));
    await store.reload();
    store.addIgnored(["A"]);
    expect(store.lookup("a", "Ana").missing).toBe(true);
    api.list.mockResolvedValueOnce(ok({ entities: [entity("a", "Ana")] }));
    await store.reload();
    expect(store.lookup("a", "Ana").missing).toBe(false);
  });

  it("una recarga fallida conserva la lista que ya había", async () => {
    const { api, store } = setup(entity("a", "Ana"));
    await store.reload();
    api.list.mockResolvedValueOnce(fail(0, "network"));
    await store.reload();
    expect(store.getState()).toMatchObject({ status: "ready" });
    expect(store.getState().entities).toHaveLength(1);
  });

  it("una respuesta que llega tarde se descarta", async () => {
    const { api, store } = setup();
    let answer!: (value: unknown) => void;
    api.list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = store.reload();
    api.list.mockResolvedValueOnce(ok({ entities: [entity("a", "Nuevo")] }));
    await store.reload();
    answer(ok({ entities: [entity("a", "Viejo")] }));
    await first;
    expect(store.lookup("a", "").name).toBe("Nuevo");
  });

  it("crear una ficha con la lista en camino no la pierde: se vuelve a pedir", async () => {
    const { api, store } = setup(entity("nueva", "Nueva"));
    let answer!: (value: unknown) => void;
    api.list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const loading = store.reload();
    await store.create("g","Nueva");
    answer(ok({ entities: [] })); // leída antes de crear
    expect(await loading).toBe(true);
    expect(api.list).toHaveBeenCalledTimes(2);
    expect(store.getState().status).toBe("ready");
    expect(store.lookup("nueva", "x")).toEqual({ name: "Nueva", missing: false, highlighted: false });
  });

  it("olvidar una ficha con la lista en camino no la trae de vuelta", async () => {
    const { api, store } = setup();
    let answer!: (value: unknown) => void;
    api.list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const loading = store.reload();
    store.forget("a");
    answer(ok({ entities: [entity("a", "Ana")] })); // leída antes del borrado
    await loading;
    expect(store.getState()).toMatchObject({ status: "ready", entities: [] });
    expect(store.lookup("a", "Ana").missing).toBe(true);
  });

  it("si al volver a pedirla falla, no se queda cargando", async () => {
    const { api, store } = setup();
    let answer!: (value: unknown) => void;
    api.list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const loading = store.reload();
    store.remember(entity("a", "Ana"));
    api.list.mockResolvedValueOnce(fail(0, "network"));
    answer(ok({ entities: [] }));
    expect(await loading).toBe(false);
    expect(store.getState().status).toBe("error");
    expect(store.getState().entities).toHaveLength(1);
  });

  it("una recarga sustituida no se resuelve hasta que se aplica la posterior", async () => {
    const { api, store } = setup();
    const answers: ((value: unknown) => void)[] = [];
    api.list.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    let settled = false;
    const first = store.reload().then((done) => ((settled = true), done));
    const second = store.reload();
    answers[0](ok({ entities: [] }));
    await new Promise((resolve) => setTimeout(resolve));
    expect(settled).toBe(false);
    answers[1](ok({ entities: [entity("a", "Ana")] }));
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(store.getState().entities).toHaveLength(1);
  });

  it("trae los grupos; si ellos fallan, la carga falla", async () => {
    const { api, store } = setup(entity("a", "Ana"));
    api.listGroups.mockResolvedValueOnce(fail(0, "network"));
    expect(await store.reload()).toBe(false);
    expect(store.getState().status).toBe("error");
    api.listGroups.mockResolvedValueOnce(ok({ groups: [{ id: "g" }] }));
    expect(await store.reload()).toBe(true);
    expect(store.getState().groups).toEqual([{ id: "g" }]);
  });

  it("guarda por qué falló la carga", async () => {
    const { api, store } = setup();
    api.list.mockResolvedValueOnce(fail(401, "unauthenticated"));
    await store.reload();
    expect(store.lastError()).toMatchObject({ status: 401, code: "unauthenticated" });
  });

  it("una ficha que ya no existe deja la lista y se marca", async () => {
    const { store } = setup(entity("a", "Ana"));
    await store.reload();
    store.forget("A");
    expect(store.getState().entities).toEqual([]);
    expect(store.lookup("a", "Ana").missing).toBe(true);
  });
});

describe("resaltado", () => {
  it("`lookup` dice si se resalta, y cada cambio avisa a los suscritos", async () => {
    const { store } = setup(entity("a", "Ana"), entity("b", "Bruno"));
    await store.reload();
    const listener = vi.fn();
    store.subscribe(listener);
    store.toggleHighlight("A");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.lookup("a", "").highlighted).toBe(true);
    expect(store.lookup("b", "").highlighted).toBe(false);
    store.toggleHighlightAll();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.lookup("b", "").highlighted).toBe(true);
    store.toggleHighlight("a");
    expect(store.getState().highlight.all).toBe(false);
    expect(store.lookup("a", "").highlighted).toBe(false);
    expect(store.lookup("b", "").highlighted).toBe(true);
  });

  it("nace con la preferencia de la cuenta y alcanza a las menciones sin ficha", async () => {
    const { api } = setup();
    const store = createMentionStore(api as unknown as EntitiesApi, "libro", true);
    expect(store.lookup("x", "Xi").highlighted).toBe(true);
    await store.reload();
    expect(store.lookup("x", "Xi")).toEqual({ name: "Xi", missing: true, highlighted: true });
  });

  it("al salir del editor se olvida la selección por ficha, no «todas»", () => {
    const { api, store } = setup();
    store.toggleHighlight("a");
    store.resetHighlightSelection();
    expect(store.lookup("a", "").highlighted).toBe(false);
    const all = createMentionStore(api as unknown as EntitiesApi, "libro", true);
    all.resetHighlightSelection();
    expect(all.getState().highlight.all).toBe(true);
  });
});

describe("crear desde el buscador", () => {
  it("añade la ficha a la lista", async () => {
    const { api, store } = setup();
    await store.reload();
    expect(await store.create("g","Nueva")).toMatchObject({ ok: true });
    expect(api.create).toHaveBeenCalledWith("libro", "g", "Nueva");
    expect(store.lookup("nueva", "x")).toEqual({ name: "Nueva", missing: false, highlighted: false });
  });

  it("no se puede repetir mientras está en marcha", async () => {
    const { api, store } = setup();
    let answer!: (value: unknown) => void;
    api.create.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const first = store.create("g","Puerto");
    expect(store.getState().creating).toBe(true);
    expect(await store.create("g","Puerto")).toBeNull();
    answer(ok(entity("p", "Puerto")));
    await first;
    expect(store.getState().creating).toBe(false);
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("con un resultado incierto recarga la lista antes de dejar repetir", async () => {
    const { api, store } = setup();
    api.create.mockResolvedValueOnce(fail(0, "network"));
    expect(await store.create("g","Ana")).toMatchObject({ ok: false, error: { code: "network" } });
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(await store.create("g","Ana")).toMatchObject({ ok: true });
  });

  it("si tampoco se pudo recargar, el siguiente intento no crea: primero hay que ver la lista", async () => {
    const { api, store } = setup();
    api.create.mockResolvedValueOnce(fail(0, "network"));
    api.list.mockResolvedValueOnce(fail(0, "network"));
    await store.create("g","Ana");
    expect(await store.create("g","Ana")).toEqual({ ok: false, checkFirst: true });
    expect(api.create).toHaveBeenCalledTimes(1);
  });

  it("un rechazo del servidor no obliga a recargar", async () => {
    const { api, store } = setup();
    api.create.mockResolvedValueOnce(fail(400, "invalid_input"));
    expect(await store.create("g","Ana")).toMatchObject({ ok: false, error: { code: "invalid_input" } });
    expect(api.list).not.toHaveBeenCalled();
  });
});
