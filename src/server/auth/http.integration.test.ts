import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";
import { base32Decode } from "./base32";
import { createAuthHandlers } from "./http";
import { parseKeyring } from "./secret-box";
import { createAuthService } from "./service";
import { hotp, timeStep } from "./totp";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const service = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } }, // todas registran desde la misma IP
});
const dev = createAuthHandlers(service, { secureCookies: false, trustProxyHeaders: false });
const prod = createAuthHandlers(service, { secureCookies: true, trustProxyHeaders: true });

const ORIGIN = "http://localhost:3000";
function request(path: string, opts: { body?: unknown; cookie?: string; origin?: string | null; method?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`${ORIGIN}${path}`, {
    method: opts.method ?? "POST",
    headers,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
  });
}

const setCookie = (res: NextResponse) => res.headers.get("set-cookie") ?? "";
const cookiePair = (res: NextResponse) => setCookie(res).split(";")[0];

let seq = 0;
const newUser = () => ({ email: `  Autor${++seq}-${Date.now()}@Example.com `, name: "Autor", password: "contraseña segura" });

/** Cuenta con 2FA activado por HTTP: la cookie completa con la que se activó y el código para el siguiente ingreso. */
async function userWithMfa() {
  const user = newUser();
  const cookie = cookiePair(await dev.register(request("/api/auth/register", { body: user })));
  const { secret } = await (await dev.startEnrollment(request("/api/auth/2fa/enroll", { cookie }))).json();
  const step = timeStep(Date.now());
  const codeAt = (s: number) => hotp(base32Decode(secret), s);
  const activated = await dev.activateEnrollment(
    request("/api/auth/2fa/activate", { cookie, body: { code: codeAt(step) } }),
  );
  expect(activated.status).toBe(200);
  expect((await activated.json()).backupCodes).toHaveLength(8);
  // El de activación ya se usó: el siguiente intervalo entra en la ventana de tolerancia.
  return { user, cookie, nextCode: codeAt(step + 1) };
}

const login = (user: ReturnType<typeof newUser>) => dev.login(request("/api/auth/login", { body: user }));
const me = (cookie: string) => dev.me(request("/api/auth/me", { method: "GET", origin: null, cookie }));

describe("handlers HTTP de autenticación", () => {
  it("registro: 201, email normalizado y cookie HttpOnly + SameSite=Lax", async () => {
    const user = newUser();
    const res = await dev.register(request("/api/auth/register", { body: user }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.user.email).toBe(user.email.trim().toLowerCase());
    expect(body.user).not.toHaveProperty("password_hash");
    const cookie = setCookie(res);
    expect(cookie).toMatch(/^sw_session=[\w-]{43};/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    expect(cookie).not.toMatch(/Secure/i);
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("en producción la cookie usa el prefijo __Host- y Secure", async () => {
    const res = await prod.register(request("/api/auth/register", { body: newUser() }));
    expect(setCookie(res)).toMatch(/^__Host-sw_session=.+;.*Secure/i);
    expect(setCookie(res)).toMatch(/Path=\//);
  });

  it("CSRF: rechaza peticiones sin Origin o desde otro origen", async () => {
    for (const origin of [null, "https://sitio-malicioso.example"]) {
      const res = await dev.login(request("/api/auth/login", { body: newUser(), origin }));
      expect(res.status).toBe(403);
      expect((await res.json()).error.code).toBe("forbidden_origin");
    }
  });

  it("valida la entrada y explica qué campo falla", async () => {
    const res = await dev.register(request("/api/auth/register", { body: { email: "no-es-email", name: "", password: "corta" } }));
    expect(res.status).toBe(400);
    const { error } = await res.json();
    expect(error.code).toBe("invalid_input");
    expect(error.details.map((d: { field: string }) => d.field).sort()).toEqual(["email", "name", "password"]);
    const notJson = await dev.login(request("/api/auth/login", { body: "{roto" }));
    expect(notJson.status).toBe(400);
  });

  it("login fallido: 401 con mensaje genérico", async () => {
    const user = newUser();
    await dev.register(request("/api/auth/register", { body: user }));
    const res = await dev.login(request("/api/auth/login", { body: { ...user, password: "otra cosa" } }));
    expect(res.status).toBe(401);
    expect((await res.json()).error).toEqual({ code: "invalid_credentials", message: "Email o contraseña incorrectos." });
  });

  it("/me: 401 sin cookie; con cookie devuelve el perfil y el estado del 2FA", async () => {
    const anon = await dev.me(request("/api/auth/me", { method: "GET", origin: null }));
    expect(anon.status).toBe(401);

    const reg = await dev.register(request("/api/auth/register", { body: newUser() }));
    const me = await dev.me(request("/api/auth/me", { method: "GET", origin: null, cookie: cookiePair(reg) }));
    expect(me.status).toBe(200);
    const body = await me.json();
    expect(body).toMatchObject({ stage: "full", user: { name: "Autor" }, mfa: { status: "NOT_ENROLLED", backupCodesLeft: 0 } });
  });

  it("logout borra la sesión y la cookie", async () => {
    const reg = await dev.register(request("/api/auth/register", { body: newUser() }));
    const out = await dev.logout(request("/api/auth/logout", { cookie: cookiePair(reg) }));
    expect(setCookie(out)).toMatch(/Max-Age=0/i);
    const me = await dev.me(request("/api/auth/me", { method: "GET", origin: null, cookie: cookiePair(reg) }));
    expect(me.status).toBe(401);
  });

  it("límite de intentos: 429 con Retry-After, usando la IP de la cabecera del proxy", async () => {
    const limited = createAuthHandlers(
      createAuthService({
        sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
        limits: { registerIp: { max: 1, windowSeconds: 3600 } },
      }),
      { secureCookies: true, trustProxyHeaders: true },
    );
    const from = (ip: string) => {
      const r = request("/api/auth/register", { body: newUser() });
      r.headers.set("x-real-ip", ip);
      return r;
    };
    expect((await limited.register(from("192.0.2.50"))).status).toBe(201);
    const blocked = await limited.register(from("192.0.2.50"));
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await limited.register(from("192.0.2.51"))).status).toBe(201);
  });

  it("acciones de 2FA sin sesión: 401", async () => {
    const res = await dev.startEnrollment(request("/api/auth/2fa/enroll"));
    expect(res.status).toBe(401);
  });

  it("con 2FA, el ingreso no revela a la persona hasta verificar el código, que entrega una cookie nueva", async () => {
    const { user, nextCode } = await userWithMfa();
    const loggedIn = await login(user);
    expect(loggedIn.status).toBe(200);
    expect(await loggedIn.json()).toEqual({ stage: "mfa_pending" });
    const pending = cookiePair(loggedIn);
    expect(await (await me(pending)).json()).toEqual({ stage: "mfa_pending" });

    const verified = await dev.verifySecondFactor(
      request("/api/auth/2fa/verify", { cookie: pending, body: { method: "totp", code: nextCode } }),
    );
    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ stage: "full" });
    const full = cookiePair(verified);
    expect(full).toMatch(/^sw_session=[\w-]{43}$/);
    expect(full).not.toBe(pending);
    expect(await (await me(full)).json()).toMatchObject({ stage: "full", mfa: { status: "ACTIVE" } });
  });

  it("intentos de segundo factor agotados: 429 too_many_attempts y se borra la cookie", async () => {
    const { user } = await userWithMfa();
    const cookie = cookiePair(await login(user));
    const wrong = () => dev.verifySecondFactor(
      request("/api/auth/2fa/verify", { cookie, body: { method: "totp", code: "abcdef" } }),
    );
    for (let i = 0; i < 4; i++) expect((await wrong()).status).toBe(401);
    const res = await wrong();
    expect(res.status).toBe(429);
    expect((await res.json()).error.code).toBe("too_many_attempts");
    expect(setCookie(res)).toMatch(/^sw_session=;.*Max-Age=0/i);
  });

  it("desactivar el 2FA: 401 con otra contraseña; con la correcta, 200 y el ingreso ya no pide código", async () => {
    const { user, cookie } = await userWithMfa();
    const disable = (password: string) => dev.disableMfa(request("/api/auth/2fa/disable", { cookie, body: { password } }));
    const wrong = await disable("otra cosa");
    expect(wrong.status).toBe(401);
    expect((await wrong.json()).error.code).toBe("invalid_credentials");

    const res = await disable(user.password);
    expect(res.status).toBe(200);
    expect(await (await login(user)).json()).toMatchObject({ stage: "full" });
  });

  it("verificar, activar y desactivar: 401 sin sesión y 403 desde otro origen", async () => {
    const cookie = cookiePair(await dev.register(request("/api/auth/register", { body: newUser() })));
    const actions = [
      ["verifySecondFactor", "/api/auth/2fa/verify", { method: "totp", code: "000000" }],
      ["activateEnrollment", "/api/auth/2fa/activate", { code: "000000" }],
      ["disableMfa", "/api/auth/2fa/disable", { password: "contraseña segura" }],
    ] as const;
    for (const [name, path, body] of actions) {
      const anon = await dev[name](request(path, { body }));
      expect(anon.status, name).toBe(401);
      const foreign = await dev[name](request(path, { body, cookie, origin: "https://sitio-malicioso.example" }));
      expect(foreign.status, name).toBe(403);
      expect((await foreign.json()).error.code).toBe("forbidden_origin");
    }
  });
});
