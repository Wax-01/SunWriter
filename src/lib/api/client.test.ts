import { afterEach, describe, expect, it, vi } from "vitest";
import { apiDownload, apiRequest, fileNameFrom, REQUEST_TIMEOUT } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("apiRequest", () => {
  it("usa el método, envía JSON y devuelve los datos", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: 2 })));
    vi.stubGlobal("fetch", fetchMock);
    expect(await apiRequest("PUT", "/x", { a: 1 })).toEqual({ ok: true, data: { version: 2 } });
    expect(fetchMock).toHaveBeenCalledWith("/x", { method: "PUT", signal: expect.any(AbortSignal), headers: { "Content-Type": "application/json" }, body: '{"a":1}' });
  });

  it("se cancela desde fuera y conserva el límite de tiempo", async () => {
    const limit = new AbortController();
    const timeout = vi.spyOn(AbortSignal, "timeout").mockReturnValue(limit.signal);
    const sent: AbortSignal[] = [];
    vi.stubGlobal("fetch", vi.fn((_path: string, init: RequestInit) => new Promise((_resolve, reject) => {
      sent.push(init.signal!);
      init.signal!.addEventListener("abort", () => reject(init.signal!.reason));
    })));
    const outside = new AbortController();
    const cancelled = apiRequest("GET", "/x", undefined, outside.signal);
    const expired = apiRequest("GET", "/x", undefined, new AbortController().signal);
    outside.abort();
    expect(sent.map((signal) => signal.aborted)).toEqual([true, false]);
    limit.abort();
    const network = { ok: false, error: { status: 0, code: "network" } };
    expect(await cancelled).toEqual(network);
    expect(await expired).toEqual(network);
    expect(timeout).toHaveBeenCalledWith(REQUEST_TIMEOUT);
    timeout.mockRestore();
  });

  it("un 204 no tiene datos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await apiRequest("DELETE", "/x")).toEqual({ ok: true, data: undefined });
  });
});

describe("apiDownload", () => {
  it("devuelve el archivo y su nombre, con acentos", async () => {
    const headers = { "Content-Disposition": `attachment; filename="La cancion.pdf"; filename*=UTF-8''La%20canci%C3%B3n.pdf` };
    const fetchMock = vi.fn().mockResolvedValue(new Response("contenido", { headers }));
    vi.stubGlobal("fetch", fetchMock);
    const result = await apiDownload("/x");
    expect(result.ok && result.data.fileName).toBe("La canción.pdf");
    expect(result.ok && (await result.data.blob.text())).toBe("contenido");
    expect(fetchMock).toHaveBeenCalledWith("/x", { signal: expect.any(AbortSignal) });
  });

  it("sin `filename*`, o mal codificado, usa `filename`; sin cabecera, ninguno", () => {
    expect(fileNameFrom('attachment; filename="libro.docx"')).toBe("libro.docx");
    expect(fileNameFrom(`attachment; filename="libro.docx"; filename*=UTF-8''%E0%A4%A`)).toBe("libro.docx");
    expect(fileNameFrom(null)).toBeNull();
  });

  it.each([
    [410, "export_expired"],
  ])("un %i entrega el código %s", async (status, code) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({ error: { code, message: "m" } }), { status })));
    expect(await apiDownload("/x")).toMatchObject({ ok: false, error: { status, code } });
  });

  it("sin red, o con el cuerpo cortado, es un fallo de red", async () => {
    const network = { ok: false, error: { status: 0, code: "network" } };
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("sin red")));
    expect(await apiDownload("/x")).toEqual(network);
    const cut = new ReadableStream({ start: (c) => c.error(new Error("cortado")) });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(cut)));
    expect(await apiDownload("/x")).toEqual(network);
  });
});

describe("apiRequest con los errores del segundo paso y de la demo", () => {
  const fail = (body: unknown) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 401 })));

  it("conserva attemptsLeft cuando details es un objeto", async () => {
    fail({ error: { code: "invalid_code", message: "m", details: { attemptsLeft: 4 } } });
    expect(await apiRequest("POST", "/x")).toMatchObject({ ok: false, error: { code: "invalid_code", attemptsLeft: 4 } });
  });

  it("ignora un attemptsLeft que no es un número", async () => {
    fail({ error: { code: "invalid_code", details: { attemptsLeft: "4" } } });
    const result = await apiRequest("POST", "/x");
    expect(!result.ok && result.error.attemptsLeft).toBeUndefined();
  });

  it("conserva qué límite se superaría", async () => {
    fail({ error: { code: "limit_reached", details: { limit: "groups", max: 20 } } });
    expect(await apiRequest("POST", "/x")).toMatchObject({ ok: false, error: { code: "limit_reached", limit: "groups" } });
  });

  it("entrega demo_expired como código", async () => {
    fail({ error: { code: "demo_expired", message: "La demo venció." } });
    expect(await apiRequest("PUT", "/x", {})).toMatchObject({ ok: false, error: { status: 401, code: "demo_expired" } });
  });
});
