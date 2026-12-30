// Demo temporal (ADR 0009), contra un Postgres real.
import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, describe, expect, inject, it } from "vitest";
import { createAuthHandlers, createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService, DEMO_COOKIE_GRACE_MS, DEMO_TTL_MS, type AuthLimits } from "../auth/service";
import { createEntityService } from "../entities/service";
import { createManuscriptHandlers } from "../manuscript/http";
import { createManuscriptService } from "../manuscript/service";
import { runMaintenance } from "../maintenance/service";
import { createDemoHandlers } from "./http";
import { DEMO_CONTENT, type DemoLocale } from "./sample-content";
import { seedDemo, type SeedServices } from "./seed";
import { createDemoService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
// El dueño no está sujeto a RLS: sirve para envejecer cuentas y contar filas de verdad.
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const manuscript = createManuscriptService({ sql });
const entities = createEntityService({ sql });
const services: SeedServices = { manuscript, entities };

function build(limits?: Partial<AuthLimits>, seedWith: SeedServices = services) {
  const auth = createAuthService({
    sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
    limits: {
      demoIp: { max: 10_000, windowSeconds: 3600 }, registerIp: { max: 10_000, windowSeconds: 3600 }, ...limits,
    },
  });
  const opts = { secureCookies: false, trustProxyHeaders: true };
  return {
    auth,
    handlers: createAuthHandlers(auth, opts),
    demo: createDemoHandlers(
      createDemoService({ auth, seed: (userId, locale) => seedDemo(seedWith, userId, locale) }), opts,
    ),
    books: createManuscriptHandlers(manuscript, createSessionGuard(auth, opts)),
  };
}
const app = build();

const ORIGIN = "http://localhost:3000";
type Opts = { body?: unknown; cookie?: string; origin?: string | null; method?: string; ip?: string };
function request(path: string, opts: Opts = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-real-ip": opts.ip ?? "192.0.2.1" };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  return new NextRequest(`${ORIGIN}${path}`, {
    method: opts.method ?? "POST", headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
}
const cookiePair = (res: NextResponse) => (res.headers.get("set-cookie") ?? "").split(";")[0];
const errorCode = async (res: NextResponse) => (await res.json()).error.code;

async function startDemo(locale: DemoLocale = "es", cookie?: string) {
  const res = await app.demo.start(request("/api/auth/demo", { body: { locale }, cookie }));
  expect(res.status).toBe(201);
  const { user } = await res.json();
  return { res, user, cookie: cookiePair(res) };
}
const me = (cookie: string) => app.handlers.me(request("/api/auth/me", { method: "GET", origin: null, cookie }));
const listBooks = (cookie: string) =>
  app.books.listProjects(request("/api/projects", { method: "GET", origin: null, cookie }));
const getBook = (cookie: string, projectId: string) =>
  app.books.getManuscript(request(`/api/projects/${projectId}/manuscript`, { method: "GET", origin: null, cookie }), {
    params: Promise.resolve({ projectId }),
  });
const bookOf = async (cookie: string): Promise<string> => (await (await listBooks(cookie)).json()).projects[0].id;

let seq = 0;
async function registerUser() {
  const body = { email: `real${++seq}-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura" };
  const res = await app.handlers.register(request("/api/auth/register", { body }));
  expect(res.status).toBe(201);
  return { cookie: cookiePair(res), user: (await res.json()).user };
}

/** Pone la demo (y sus sesiones) en el pasado. */
async function expire(userId: string) {
  await owner`UPDATE sunwriter.users SET demo_expires_at = now() - interval '1 second' WHERE id = ${userId}`;
  await owner`UPDATE sunwriter.sessions SET expires_at = now() - interval '1 second' WHERE user_id = ${userId}`;
}
const demoCount = async () =>
  (await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.users WHERE demo_expires_at IS NOT NULL`)[0].n;

describe("crear una demo", () => {
  it("201: cuenta marcada a 24 h, sesión completa con el mismo vencimiento y cookie 7 días más larga", async () => {
    const before = Date.now();
    const res = await app.demo.start(request("/api/auth/demo", { body: { locale: "es" } }));
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const { user, stage } = await res.json();
    expect(stage).toBe("full");
    expect(user.name).toBe("Demo");
    expect(user.email).toMatch(/^demo-[0-9a-f-]{36}@demo\.invalid$/);
    const expires = Date.parse(user.demoExpiresAt);
    expect(expires).toBeGreaterThanOrEqual(before + DEMO_TTL_MS);
    expect(expires).toBeLessThanOrEqual(Date.now() + DEMO_TTL_MS);

    const [session] = await owner<{ stage: string; expires_at: Date }[]>`
      SELECT stage, expires_at FROM sunwriter.sessions WHERE user_id = ${user.id}`;
    expect(session).toEqual({ stage: "full", expires_at: new Date(expires) });

    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^sw_session=demo_[\w-]{43};/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=lax/i);
    // La cabecera Expires no lleva milisegundos.
    const cookieExpires = Date.parse(/Expires=([^;]+)/i.exec(cookie)![1]);
    expect(Math.abs(cookieExpires - (expires + DEMO_COOKIE_GRACE_MS))).toBeLessThan(1000);

    const body = await (await me(cookiePair(res))).json();
    expect(body.user.demoExpiresAt).toBe(user.demoExpiresAt);
  });

  it("en producción: cookie __Host- y Secure, que vence 7 días después que la cuenta", async () => {
    const prod = createDemoHandlers(
      createDemoService({ auth: app.auth, seed: (userId, locale) => seedDemo(services, userId, locale) }),
      { secureCookies: true, trustProxyHeaders: true },
    );
    const res = await prod.start(request("/api/auth/demo", { body: { locale: "es" } }));
    expect(res.status).toBe(201);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toMatch(/^__Host-sw_session=demo_[\w-]{43};/);
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; Path=\/;/i);
    expect(cookie).not.toMatch(/Domain=/i);
    const expires = Date.parse((await res.json()).user.demoExpiresAt);
    const cookieExpires = Date.parse(/Expires=([^;]+)/i.exec(cookie)![1]);
    expect(Math.abs(cookieExpires - (expires + DEMO_COOKIE_GRACE_MS))).toBeLessThan(1000);
  });

  it("una cuenta normal lleva demoExpiresAt null", async () => {
    const real = await registerUser();
    expect(real.user.demoExpiresAt).toBeNull();
    expect((await (await me(real.cookie)).json()).user.demoExpiresAt).toBeNull();
  });

  for (const locale of ["es", "en"] as const) {
    it(`siembra el contenido en ${locale}, con menciones guardadas y ninguna ignorada`, async () => {
      const content = DEMO_CONTENT[locale];
      const ignored: string[] = [];
      const spy = build(undefined, {
        entities,
        manuscript: {
          ...manuscript,
          saveContent: async (...args) => {
            const saved = await manuscript.saveContent(...args);
            ignored.push(...saved.ignoredMentions);
            return saved;
          },
        },
      });
      const res = await spy.demo.start(request("/api/auth/demo", { body: { locale } }));
      expect(res.status).toBe(201);
      const cookie = cookiePair(res);
      const userId = (await res.json()).user.id;

      const book = await (await getBook(cookie, await bookOf(cookie))).json();
      expect(book.project.title).toBe(content.projectTitle);
      expect(book.project.chapter_numbering).toBe("none"); // los de ejemplo tienen título propio
      expect(book.chapters.map((c: { title: string }) => c.title)).toEqual(content.chapters.map((c) => c.title));
      expect(book.chapters.flatMap((c: { scenes: { title: string; synopsis: string }[] }) =>
        c.scenes.map((s) => [s.title, s.synopsis]))).toEqual(
        content.chapters.flatMap((c) => c.scenes.map((s) => [s.title, s.synopsis])));

      expect(ignored).toEqual([]);
      const rows = await owner<{ scenes: number; cards: number }[]>`
        SELECT count(DISTINCT m.scene_id)::int AS scenes, count(DISTINCT m.entity_id)::int AS cards
        FROM sunwriter.scene_entities m JOIN sunwriter.scenes s ON s.id = m.scene_id WHERE s.owner_id = ${userId}`;
      expect(rows[0]).toEqual({
        scenes: content.chapters.flatMap((c) => c.scenes).length,
        cards: content.characters.length + content.places.length,
      });
    });
  }

  it("no se puede entrar a una demo por el formulario de ingreso", async () => {
    const { user } = await startDemo();
    for (const password of ["!", "demo", "Demo", "contraseña segura"]) {
      const res = await app.handlers.login(request("/api/auth/login", { body: { email: user.email, password } }));
      expect(res.status).toBe(401);
      expect(await errorCode(res)).toBe("invalid_credentials");
    }
  });

  it("aislamiento: dos demos y una cuenta normal no se ven entre sí (404)", async () => {
    const a = await startDemo();
    const b = await startDemo("en");
    const real = await registerUser();
    const realBook = (await manuscript.createProject(real.user.id, "Mi novela")).id;
    const [bookA, bookB] = [await bookOf(a.cookie), await bookOf(b.cookie)];
    for (const [cookie, projectId] of [
      [a.cookie, bookB], [b.cookie, bookA], [a.cookie, realBook], [real.cookie, bookA],
    ]) {
      const res = await getBook(cookie, projectId);
      expect(res.status).toBe(404);
      expect(await errorCode(res)).toBe("not_found");
    }
  });

  it("con una demo vigente devuelve la misma cuenta, sin crear otra ni cambiar la cookie", async () => {
    const limited = build({ demoIp: { max: 1, windowSeconds: 3600 } });
    const from = (cookie?: string) => request("/api/auth/demo", { body: { locale: "es" }, cookie, ip: "192.0.2.30" });
    const first = await limited.demo.start(from());
    expect(first.status).toBe(201);
    const { user } = await first.json();
    const before = await demoCount();
    const again = await limited.demo.start(from(cookiePair(first)));
    expect(again.status).toBe(200);
    expect((await again.json()).user.id).toBe(user.id);
    expect(again.headers.get("set-cookie")).toBeNull();
    expect(await demoCount()).toBe(before);
  });

  it("con una sesión de cuenta normal: 409; con una sesión a medias, crea la demo", async () => {
    const real = await registerUser();
    const res = await app.demo.start(request("/api/auth/demo", { body: { locale: "es" }, cookie: real.cookie }));
    expect(res.status).toBe(409);
    expect(await errorCode(res)).toBe("already_authenticated");

    await owner`UPDATE sunwriter.sessions SET stage = 'mfa_pending' WHERE user_id = ${real.user.id}`;
    await startDemo("es", real.cookie);
  });

  it("exige el mismo origen y un locale válido", async () => {
    const before = await demoCount();
    for (const origin of [null, "https://sitio-malicioso.example"]) {
      const res = await app.demo.start(request("/api/auth/demo", { body: { locale: "es" }, origin }));
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("forbidden_origin");
    }
    for (const body of [{}, { locale: "fr" }]) {
      const res = await app.demo.start(request("/api/auth/demo", { body }));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_input");
    }
    expect(await demoCount()).toBe(before);
  });

  it("límite: la sexta de la misma IP responde 429 con Retry-After; otra IP no se ve afectada", async () => {
    const limited = build({ demoIp: { max: 5, windowSeconds: 3600 } });
    const from = (ip: string) => limited.demo.start(request("/api/auth/demo", { body: { locale: "es" }, ip }));
    for (let i = 0; i < 5; i++) expect((await from("192.0.2.40")).status).toBe(201);
    const blocked = await from("192.0.2.40");
    expect(blocked.status).toBe(429);
    expect(await errorCode(blocked)).toBe("rate_limited");
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await from("192.0.2.41")).status).toBe(201);
  });

  it("si la siembra falla no queda la cuenta ni se manda cookie", async () => {
    const broken = build(undefined, {
      entities,
      manuscript: { ...manuscript, saveContent: () => Promise.reject(new Error("fallo provocado")) },
    });
    const before = await demoCount();
    const res = await broken.demo.start(request("/api/auth/demo", { body: { locale: "es" } }));
    expect(res.status).toBe(500);
    expect(res.headers.get("set-cookie")).toBeNull();
    expect(await demoCount()).toBe(before);
  });
});

describe("restricciones y vencimiento", () => {
  it("2FA: la demo recibe 403 demo_restricted; una cuenta normal puede activarlo", async () => {
    const { cookie } = await startDemo();
    for (const res of [
      await app.handlers.startEnrollment(request("/api/auth/2fa/enroll", { cookie })),
      await app.handlers.activateEnrollment(request("/api/auth/2fa/activate", { cookie, body: { code: "000000" } })),
    ]) {
      expect(res.status).toBe(403);
      expect(await errorCode(res)).toBe("demo_restricted");
    }
    const real = await registerUser();
    const ok = await app.handlers.startEnrollment(request("/api/auth/2fa/enroll", { cookie: real.cookie }));
    expect(ok.status).toBe(200);
  });

  it("vencida responde demo_expired sin borrar la cookie, antes y después del mantenimiento", async () => {
    const { cookie, user } = await startDemo();
    await expire(user.id);
    const check = async () => {
      for (const res of [
        await me(cookie), await listBooks(cookie),
        await app.handlers.startEnrollment(request("/api/auth/2fa/enroll", { cookie })),
      ]) {
        expect(res.status).toBe(401);
        expect(await errorCode(res)).toBe("demo_expired");
        expect(res.headers.get("set-cookie")).toBeNull();
      }
    };
    await check();
    expect((await runMaintenance({ sql })).ok).toBe(true);
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.users WHERE id = ${user.id}`;
    expect(n).toBe(0);
    await check();
  });

  it("con la cookie de una demo vencida, pedir otra crea una cuenta nueva", async () => {
    const old = await startDemo();
    await expire(old.user.id);
    const next = await startDemo("es", old.cookie); // startDemo exige 201
    expect(next.user.id).not.toBe(old.user.id);
    expect(next.cookie).not.toBe(old.cookie);
    expect((await me(next.cookie)).status).toBe(200);
  });

  it("un token normal vencido sigue respondiendo unauthenticated", async () => {
    const real = await registerUser();
    await owner`UPDATE sunwriter.sessions SET expires_at = now() - interval '1 second' WHERE user_id = ${real.user.id}`;
    for (const res of [await me(real.cookie), await listBooks(real.cookie)]) {
      expect(res.status).toBe(401);
      expect(await errorCode(res)).toBe("unauthenticated");
    }
  });
});
