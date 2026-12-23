import { afterEach, describe, expect, it, vi } from "vitest";
import { apiRequest } from "./client";

afterEach(() => vi.unstubAllGlobals());

describe("apiRequest", () => {
  it("usa el método, envía JSON y devuelve los datos", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ version: 2 })));
    vi.stubGlobal("fetch", fetchMock);
    expect(await apiRequest("PUT", "/x", { a: 1 })).toEqual({ ok: true, data: { version: 2 } });
    expect(fetchMock).toHaveBeenCalledWith("/x", { method: "PUT", signal: expect.any(AbortSignal), headers: { "Content-Type": "application/json" }, body: '{"a":1}' });
  });

  it("un 204 no tiene datos", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    expect(await apiRequest("DELETE", "/x")).toEqual({ ok: true, data: undefined });
  });
});
