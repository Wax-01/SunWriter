import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { withUser } from "../db/with-user";
import { createManuscriptService } from "../manuscript/service";
import { createSearchHandlers } from "./http";
import { createSearchService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const guard = createSessionGuard(auth, { secureCookies: false });
const handlers = (options: { max?: number; timeoutMs?: number } = {}) => createSearchHandlers(
  createSearchService({ sql, timeoutMs: options.timeoutMs, limit: { max: options.max ?? 10_000, windowSeconds: 3600 } }),
  guard,
);
const h = handlers();

type Author = { cookie: string; userId: string; projectId: string; seriesId: string };
let seq = 0;
async function author(): Promise<Author> {
  const { session, user } = await auth.register({
    email: `http-busqueda${++seq}-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  const books = createManuscriptService({ sql });
  const projectId = (await books.createProject(user.id, "Novela")).id;
  const [s] = await withUser(sql, user.id, (tx) =>
    tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga') RETURNING id`);
  await withUser(sql, user.id, (tx) =>
    tx`UPDATE sunwriter.projects SET series_id = ${s.id}, series_position = 'a0' WHERE id = ${projectId}`);
  const chapter = await books.createChapter(user.id, projectId, "I");
  const scene = await books.createScene(user.id, chapter.id, "s");
  await books.saveContent(user.id, scene.id, {
    content: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "El faro secreto" }] }] },
    baseVersion: 1,
  });
  return { cookie: `sw_session=${session.token}`, userId: user.id, projectId, seriesId: s.id };
}

let alice: Author;
let bob: Author;
beforeAll(async () => {
  alice = await author();
  bob = await author();
});

const req = (query: string, cookie: string | null = alice.cookie) =>
  new NextRequest(`http://localhost:3000/x${query}`, { headers: cookie ? { cookie } : {} });
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });
const errorOf = async (res: NextResponse) => (await res.json()).error;

const inBook = (query: string, who = alice, cookie: string | null = who.cookie, api = h) =>
  api.searchProject(req(query, cookie), ctx({ projectId: who.projectId }));
const inSeries = (query: string, who = alice, cookie: string | null = who.cookie) =>
  h.searchSeries(req(query, cookie), ctx({ seriesId: who.seriesId }));

describe("API de búsqueda", () => {
  it("responde en el libro y en la saga, sin caché", async () => {
    for (const res of [await inBook("?q=FARO"), await inSeries("?q=faro")]) {
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("no-store");
      expect(await res.json()).toMatchObject({
        books: [{ id: alice.projectId, chapters: [{ scenes: [{ matchCount: 1, fragments: [
          { text: "El faro secreto", matches: [{ start: 3, end: 7 }] },
        ] }] }] }],
        nextCursor: null,
        totalScenes: 1,
      });
    }
  });

  it("sin sesión: 401", async () => {
    expect((await inBook("?q=faro", alice, null)).status).toBe(401);
    expect((await inSeries("?q=faro", alice, null)).status).toBe(401);
  });

  it("lo ajeno, lo inexistente y lo que no es UUID: 404 sin datos", async () => {
    for (const res of [await inBook("?q=faro", alice, bob.cookie), await inSeries("?q=faro", alice, bob.cookie)]) {
      expect(res.status).toBe(404);
      const body = await res.text();
      expect(body).toContain("not_found");
      expect(body).not.toContain("secreto");
    }
    for (const projectId of ["no-es-uuid", "00000000-0000-4000-8000-000000000000"]) {
      expect((await h.searchProject(req("?q=faro"), ctx({ projectId }))).status).toBe(404);
    }
    expect((await h.searchSeries(req("?q=faro"), ctx({ seriesId: "x" }))).status).toBe(404);
  });

  it("errores 400 con su code", async () => {
    const cases = [
      ["", "search_query_too_short"], ["?q=a", "search_query_too_short"],
      [`?q=${"a".repeat(101)}`, "search_query_too_long"], ["?q=a%00b", "invalid_input"],
      ["?q=faro&limit=51", "invalid_input"], ["?q=faro&cursor=xx", "invalid_input"],
    ];
    for (const [query, code] of cases) {
      const res = await inBook(query);
      expect(res.status).toBe(400);
      expect((await errorOf(res)).code).toBe(code);
    }
  });

  it("429 con Retry-After; un 400 no gasta, un 404 sí, y otra persona no se ve afectada", async () => {
    const limited = handlers({ max: 2 });
    const who = await author();
    expect((await inBook("?q=a", who, who.cookie, limited)).status).toBe(400);
    const missing = await limited.searchProject(
      req("?q=faro", who.cookie), ctx({ projectId: "00000000-0000-4000-8000-000000000000" }));
    expect(missing.status).toBe(404);
    expect((await inBook("?q=faro", who, who.cookie, limited)).status).toBe(200);

    const over = await inBook("?q=faro", who, who.cookie, limited);
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await errorOf(over)).code).toBe("rate_limited");
    // La saga comparte el contador.
    const series = await limited.searchSeries(req("?q=faro", who.cookie), ctx({ seriesId: who.seriesId }));
    expect(series.status).toBe(429);
    const other = await author(); // nueva: el contador es por persona y "bob" ya gastó en otras pruebas
    expect((await inBook("?q=faro", other, other.cookie, limited)).status).toBe(200);
  });

  it("503 si la consulta tarda demasiado", async () => {
    const quick = handlers({ timeoutMs: 200 });
    await owner.begin(async (tx) => {
      await tx`LOCK TABLE sunwriter.scenes IN ACCESS EXCLUSIVE MODE`;
      const res = await inBook("?q=faro", alice, alice.cookie, quick);
      expect(res.status).toBe(503);
      expect((await errorOf(res)).code).toBe("search_timeout");
    });
  });
});
