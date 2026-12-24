import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { hashSessionToken } from "../auth/session-token";
import { withUser } from "../db/with-user";
import { createPreferencesHandlers } from "./http";
import { DEFAULT_PREFERENCES } from "./schemas";
import { preferencesForToken } from "./session";
import { createPreferencesService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const preferences = createPreferencesService({ sql });
const h = createPreferencesHandlers(preferences, createSessionGuard(auth, { secureCookies: false }));

const ORIGIN = "http://localhost:3000";
let seq = 0;
async function newAccount(): Promise<{ token: string; cookie: string; userId: string }> {
  const { user, session } = await auth.register({
    email: `http-preferencias${++seq}-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  return { token: session.token, cookie: `sw_session=${session.token}`, userId: user.id };
}

let alice: { token: string; cookie: string; userId: string };
let bob: { token: string; cookie: string; userId: string };
beforeAll(async () => {
  [alice, bob] = await Promise.all([newAccount(), newAccount()]);
});

function req(method: string, body?: unknown, opts: { cookie?: string | null; origin?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  if (origin) headers.origin = origin;
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`${ORIGIN}/api/me/preferences`, {
    method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const json = async (res: NextResponse) => res.json();

describe("API de preferencias", () => {
  it("sin sesión: 401 en la lectura y en el parche", async () => {
    expect((await h.get(req("GET"))).status).toBe(401);
    expect((await h.update(req("PATCH", { mode: "dark" }))).status).toBe(401);
  });

  it("con la sesión a medias (segundo factor pendiente): 403 mfa_required", async () => {
    const [u] = await sql<{ id: string }[]>`
      INSERT INTO sunwriter.users (email, name, password_hash)
      VALUES (${`mfa-preferencias-${Date.now()}@example.com`}, 'Autora', 'scrypt$test') RETURNING id`;
    const token = `pendiente-${randomBytes(16).toString("hex")}`;
    await sql`
      INSERT INTO sunwriter.sessions (user_id, token_hash, stage, expires_at)
      VALUES (${u.id}, ${hashSessionToken(token)}, 'mfa_pending', now() + interval '5 minutes')`;
    const res = await h.get(req("GET", undefined, { cookie: `sw_session=${token}` }));
    expect(res.status).toBe(403);
    expect((await json(res)).error.code).toBe("mfa_required");
  });

  it("una cuenta nueva lee los valores por defecto, sin caché", async () => {
    const res = await h.get(req("GET", undefined, { cookie: alice.cookie }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await json(res)).toEqual(DEFAULT_PREFERENCES);
  });

  it("el PATCH parcial conserva las demás y responde con las preferencias completas", async () => {
    const first = await h.update(req("PATCH", { mode: "dark" }, { cookie: alice.cookie }));
    expect(first.status).toBe(200);
    expect(await json(first)).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark" });
    const second = await h.update(req("PATCH", { palette: "neutral", entityPanelCollapsed: true }, { cookie: alice.cookie }));
    expect(await json(second)).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral", entityPanelCollapsed: true });
    expect(await json(await h.get(req("GET", undefined, { cookie: alice.cookie })))).toEqual({
      ...DEFAULT_PREFERENCES, mode: "dark", palette: "neutral", entityPanelCollapsed: true,
    });
  });

  it("highlightMentions se guarda por PATCH y vuelve en la lectura", async () => {
    const account = await newAccount();
    const res = await h.update(req("PATCH", { highlightMentions: true }, { cookie: account.cookie }));
    expect(res.status).toBe(200);
    expect(await json(await h.get(req("GET", undefined, { cookie: account.cookie })))).toEqual({ ...DEFAULT_PREFERENCES, highlightMentions: true });
  });

  it("sheetFontSize y hideSceneTitles se guardan por PATCH y vuelven en la lectura", async () => {
    const account = await newAccount();
    const res = await h.update(req("PATCH", { sheetFontSize: "xlarge", hideSceneTitles: true }, { cookie: account.cookie }));
    expect(res.status).toBe(200);
    expect(await json(await h.get(req("GET", undefined, { cookie: account.cookie })))).toEqual({
      ...DEFAULT_PREFERENCES, sheetFontSize: "xlarge", hideSceneTitles: true,
    });
  });

  it("valores o campos desconocidos y cuerpo vacío: 400 invalid_input con un error por campo, y no guarda nada", async () => {
    const before = await json(await h.get(req("GET", undefined, { cookie: alice.cookie })));
    const bad = await h.update(req("PATCH", { palette: "violeta", mode: "dark", foo: 1, structurePanelCollapsed: "sí" }, { cookie: alice.cookie }));
    expect(bad.status).toBe(400);
    const body = await json(bad);
    expect(body.error.code).toBe("invalid_input");
    expect(body.error.details.map((d: { field: string }) => d.field).sort()).toEqual(["foo", "palette", "structurePanelCollapsed"]);

    const empty = await h.update(req("PATCH", {}, { cookie: alice.cookie }));
    expect(empty.status).toBe(400);
    expect((await json(empty)).error.details[0].message).toBe("Indica al menos una preferencia.");
    expect((await h.update(req("PATCH", "no es json", { cookie: alice.cookie }))).status).toBe(400);
    expect((await h.update(req("PATCH", [], { cookie: alice.cookie }))).status).toBe(400);

    expect(await json(await h.get(req("GET", undefined, { cookie: alice.cookie })))).toEqual(before);
  });

  it("el PATCH exige el mismo origen (CSRF): 403 y no guarda nada", async () => {
    const other = await h.update(req("PATCH", { mode: "system" }, { cookie: alice.cookie, origin: "https://malo.example" }));
    expect(other.status).toBe(403);
    const none = await h.update(req("PATCH", { mode: "system" }, { cookie: alice.cookie, origin: null }));
    expect(none.status).toBe(403);
    expect((await json(await h.get(req("GET", undefined, { cookie: alice.cookie })))).mode).toBe("dark");
  });

  it("cada cuenta ve y cambia solo las suyas", async () => {
    expect(await json(await h.get(req("GET", undefined, { cookie: bob.cookie })))).toEqual(DEFAULT_PREFERENCES);
    await h.update(req("PATCH", { sheetFont: "sans" }, { cookie: bob.cookie }));
    expect((await json(await h.get(req("GET", undefined, { cookie: bob.cookie })))).sheetFont).toBe("sans");
    expect((await json(await h.get(req("GET", undefined, { cookie: alice.cookie })))).sheetFont).toBe("serif");
  });

  it("un valor obsoleto en la base se lee como el valor por defecto", async () => {
    const stale = await newAccount();
    await withUser(sql, stale.userId, (tx) => tx`
      INSERT INTO sunwriter.user_preferences (preferences) VALUES ('{"palette": "violeta", "mode": "dark"}')`);
    expect(await json(await h.get(req("GET", undefined, { cookie: stale.cookie })))).toEqual({ ...DEFAULT_PREFERENCES, mode: "dark" });
  });
});

describe("preferencias para un layout (sin HTTP)", () => {
  const read = (token: string | undefined) => preferencesForToken(token, { auth, preferences });

  it("con un token válido devuelve las preferencias de esa cuenta", async () => {
    await preferences.updatePreferences(bob.userId, { mode: "system", palette: "neutral" });
    expect(await read(bob.token)).toEqual({ ...DEFAULT_PREFERENCES, mode: "system", palette: "neutral", sheetFont: "sans" });
    expect((await read(alice.token)).palette).toBe("neutral");
    expect((await read(alice.token)).mode).toBe("dark");
  });

  it("sin token o con un token inválido devuelve los valores por defecto", async () => {
    expect(await read(undefined)).toEqual(DEFAULT_PREFERENCES);
    expect(await read("")).toEqual(DEFAULT_PREFERENCES);
    expect(await read("token-que-no-existe")).toEqual(DEFAULT_PREFERENCES);
  });

  it("con una sesión a medias (mfa_pending) devuelve los valores por defecto, no las de la cuenta", async () => {
    const account = await newAccount();
    await preferences.updatePreferences(account.userId, { mode: "dark" });
    const token = `pendiente-${randomBytes(16).toString("hex")}`;
    await sql`
      INSERT INTO sunwriter.sessions (user_id, token_hash, stage, expires_at)
      VALUES (${account.userId}, ${hashSessionToken(token)}, 'mfa_pending', now() + interval '5 minutes')`;
    expect(await read(token)).toEqual(DEFAULT_PREFERENCES);
    expect(await read(account.token)).toMatchObject({ mode: "dark" });
  });

  it("con una sesión vencida devuelve los valores por defecto", async () => {
    const account = await newAccount();
    await preferences.updatePreferences(account.userId, { mode: "dark" });
    const token = `vencida-${randomBytes(16).toString("hex")}`;
    await sql`
      INSERT INTO sunwriter.sessions (user_id, token_hash, stage, expires_at)
      VALUES (${account.userId}, ${hashSessionToken(token)}, 'full', now() - interval '1 minute')`;
    expect(await read(token)).toEqual(DEFAULT_PREFERENCES);
  });
});
