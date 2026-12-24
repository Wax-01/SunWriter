import { afterEach, describe, expect, it, vi } from "vitest";
import {
  activateRequest, demoRequest, disableRequest, enrollRequest, loginRequest, logoutRequest, meRequest, parseRetryAfter,
  readApiError, registerRequest, verifyRequest,
} from "./client";

const json = (body: unknown, init?: ResponseInit) =>
  new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" }, ...init });

afterEach(() => vi.unstubAllGlobals());

describe("parseRetryAfter", () => {
  it("lee segundos", () => {
    expect(parseRetryAfter("30")).toBe(30);
    expect(parseRetryAfter("0")).toBe(0);
    expect(parseRetryAfter(" 12 ")).toBe(12);
  });
  it("devuelve undefined si falta o no es un número válido", () => {
    for (const v of [null, "", "  ", "abc", "-5", "Wed, 21 Oct 2026 07:28:00 GMT", "Infinity"]) {
      expect(parseRetryAfter(v), String(v)).toBeUndefined();
    }
  });
});

describe("readApiError", () => {
  it("lee code, message y details del error de la API", async () => {
    const res = json(
      { error: { code: "invalid_input", message: "Datos inválidos.", details: [{ field: "email", message: "Email inválido" }] } },
      { status: 400 },
    );
    expect(await readApiError(res)).toEqual({
      status: 400, code: "invalid_input", message: "Datos inválidos.",
      details: [{ field: "email", message: "Email inválido" }], retryAfterSeconds: undefined,
    });
  });

  it("lee Retry-After en un 429", async () => {
    const res = json({ error: { code: "rate_limited", message: "Demasiados intentos." } }, { status: 429, headers: { "Retry-After": "90" } });
    const e = await readApiError(res);
    expect(e.code).toBe("rate_limited");
    expect(e.retryAfterSeconds).toBe(90);
  });

  it("Retry-After ausente o inválido deja retryAfterSeconds sin definir", async () => {
    expect((await readApiError(json({ error: { code: "rate_limited" } }, { status: 429 }))).retryAfterSeconds).toBeUndefined();
    const bad = json({ error: { code: "rate_limited" } }, { status: 429, headers: { "Retry-After": "pronto" } });
    expect((await readApiError(bad)).retryAfterSeconds).toBeUndefined();
  });

  it("una respuesta que no es JSON o no tiene la forma esperada da el código unknown", async () => {
    expect(await readApiError(new Response("<html>502</html>", { status: 502 }))).toMatchObject({ status: 502, code: "unknown" });
    expect(await readApiError(json({ algo: 1 }, { status: 500 }))).toMatchObject({ status: 500, code: "unknown" });
    expect(await readApiError(json({ error: "texto" }, { status: 500 }))).toMatchObject({ code: "unknown" });
    expect(await readApiError(json({ error: { code: 42 } }, { status: 500 }))).toMatchObject({ code: "unknown" });
  });

  it("descarta los details que no tienen la forma {field, message}", async () => {
    const res = json({ error: { code: "invalid_input", details: [{ field: "name", message: "x" }, null, { message: "sin campo" }, 3] } }, { status: 400 });
    expect((await readApiError(res)).details).toEqual([{ field: "name", message: "x" }]);
  });
});

describe("llamadas a /api/auth", () => {
  it("registerRequest envía JSON por POST y devuelve los datos", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ user: { id: "1" }, stage: "full" }, { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await registerRequest({ name: "Ana", email: "ana@x.com", password: "12345678" });
    expect(r).toEqual({ ok: true, data: { user: { id: "1" }, stage: "full" } });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/register");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ name: "Ana", email: "ana@x.com", password: "12345678" });
  });

  it("loginRequest devuelve el error traducible cuando la API responde con error", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ error: { code: "invalid_credentials", message: "x" } }, { status: 401 })));
    const r = await loginRequest({ email: "ana@x.com", password: "mala" });
    expect(r).toMatchObject({ ok: false, error: { status: 401, code: "invalid_credentials" } });
  });

  it("loginRequest conserva stage mfa_pending", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(json({ stage: "mfa_pending" })));
    expect(await loginRequest({ email: "a@x.com", password: "x" })).toEqual({ ok: true, data: { stage: "mfa_pending" } });
  });

  it("logoutRequest no envía cuerpo", async () => {
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await logoutRequest();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/auth/logout");
    expect(init.body).toBeUndefined();
  });

  it("si no hay red, el código es network", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    expect(await logoutRequest()).toEqual({ ok: false, error: { status: 0, code: "network" } });
  });

  it("una respuesta OK que no es JSON es un error unknown", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("ok", { status: 200 })));
    expect(await logoutRequest()).toMatchObject({ ok: false, error: { code: "unknown" } });
  });
});

describe("llamadas de la demo y del 2FA", () => {
  it.each([
    ["demo", () => demoRequest("en"), "POST", "/api/auth/demo", { locale: "en" }],
    ["me", () => meRequest(), "GET", "/api/auth/me", undefined],
    ["verificar", () => verifyRequest("backup", "ABCD-2345"), "POST", "/api/auth/2fa/verify", { method: "backup", code: "ABCD-2345" }],
    ["preparar", () => enrollRequest(), "POST", "/api/auth/2fa/enroll", undefined],
    ["activar", () => activateRequest("123456"), "POST", "/api/auth/2fa/activate", { code: "123456" }],
    ["desactivar", () => disableRequest("secreta"), "POST", "/api/auth/2fa/disable", { password: "secreta" }],
  ])("%s usa su método, ruta y cuerpo", async (_name, call, method, path, body) => {
    const fetchMock = vi.fn().mockResolvedValue(json({ ok: true }));
    vi.stubGlobal("fetch", fetchMock);
    await call();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(path);
    expect(init.method).toBe(method);
    expect(init.body === undefined ? undefined : JSON.parse(init.body)).toEqual(body);
  });
});
