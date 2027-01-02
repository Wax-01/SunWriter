import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { createManuscriptService } from "../manuscript/service";
import { createOutlineHandlers } from "./http";
import { createOutlineService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const h = createOutlineHandlers(createOutlineService({ sql }), createSessionGuard(auth, { secureCookies: false }));
const books = createManuscriptService({ sql });

const ORIGIN = "http://localhost:3000";

async function register(who: string) {
  const { user, session } = await auth.register({
    email: `http-escaleta-${who}-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  return { cookie: `sw_session=${session.token}`, userId: user.id };
}

let alice: { cookie: string; userId: string };
let bob: { cookie: string; userId: string };
let ids: { projectId: string; chapterId: string; sceneId: string };
beforeAll(async () => {
  [alice, bob] = await Promise.all([register("alice"), register("bob")]);
  const book = await books.createProject(alice.userId, "Libro");
  const chapter = await books.createChapter(alice.userId, book.id, "Uno");
  const scene = await books.createScene(alice.userId, chapter.id, "Puerta");
  ids = { projectId: book.id, chapterId: chapter.id, sceneId: scene.id };
});

function req(method: string, body?: unknown, opts: { cookie?: string | null; origin?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: opts.origin ?? ORIGIN };
  const c = opts.cookie === undefined ? alice.cookie : opts.cookie;
  if (c) headers.cookie = c;
  return new NextRequest(`${ORIGIN}/api/projects`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });
const error = async (res: NextResponse) => (await res.json()).error;

type Opts = Parameters<typeof req>[2];
/** Las cuatro rutas, con un cuerpo válido. */
const routes = (opts?: Opts) => ({
  read: () => h.getOutline(req("GET", undefined, opts), ctx({ projectId: ids.projectId })),
  columns: () => h.updateColumns(req("PATCH", { baseVersion: 1, columns: [] }, opts), ctx({ projectId: ids.projectId })),
  chapter: () => h.updateChapter(req("PATCH", { baseVersion: 1, storyDate: "x" }, opts), ctx({ chapterId: ids.chapterId })),
  synopsis: () => h.updateSynopsis(req("PATCH", { baseVersion: 1, synopsis: "x" }, opts), ctx({ sceneId: ids.sceneId })),
});

describe("API de la escaleta", () => {
  it("sin sesión: 401", async () => {
    for (const call of Object.values(routes({ cookie: null }))) expect((await call()).status).toBe(401);
  });

  it("cada ruta: lo ajeno es 404", async () => {
    for (const [name, call] of Object.entries(routes({ cookie: bob.cookie }))) {
      expect((await call()).status, name).toBe(404);
    }
  });

  it("un id que no es UUID es 404", async () => {
    const bad = "no-es-un-id";
    for (const res of [
      await h.getOutline(req("GET"), ctx({ projectId: bad })),
      await h.updateColumns(req("PATCH", {}), ctx({ projectId: bad })),
      await h.updateChapter(req("PATCH", {}), ctx({ chapterId: bad })),
      await h.updateSynopsis(req("PATCH", {}), ctx({ sceneId: bad })),
    ]) expect(res.status).toBe(404);
  });

  it("las escrituras exigen el mismo origen", async () => {
    const { columns, chapter, synopsis } = routes({ origin: "https://otro-sitio.example" });
    for (const call of [columns, chapter, synopsis]) expect((await call()).status).toBe(403);
  });

  it("un texto o una versión que la BD no admite es 400, no 500", async () => {
    const project = ctx({ projectId: ids.projectId });
    const chapter = ctx({ chapterId: ids.chapterId });
    const scene = ctx({ sceneId: ids.sceneId });
    for (const res of [
      await h.updateChapter(req("PATCH", { baseVersion: 1, storyDate: "a\u0000" }), chapter),
      await h.updateChapter(req("PATCH", { baseVersion: 1, values: { c_a: "a\ud800" } }), chapter),
      await h.updateSynopsis(req("PATCH", { baseVersion: 1, synopsis: "a\u0000" }), scene),
      await h.updateSynopsis(req("PATCH", { baseVersion: 2_147_483_648, synopsis: "a" }), scene),
      await h.updateColumns(req("PATCH", { baseVersion: 1, columns: [{ label: "a\u0000", type: "text" }] }), project),
    ]) {
      expect(res.status).toBe(400);
      expect((await error(res)).code).toBe("invalid_input");
    }
  });

  it("flujo completo, con sus códigos", async () => {
    const project = ctx({ projectId: ids.projectId });
    const chapter = ctx({ chapterId: ids.chapterId });

    const added = await h.updateColumns(req("PATCH", { baseVersion: 1, columns: [{ label: " Tensión ", type: "text" }] }), project);
    expect(added.status).toBe(200);
    const { columns } = await added.json();
    expect(columns[0].label).toBe("Tensión");

    const long = "x".repeat(10_000);
    const saved = await h.updateChapter(req("PATCH", { baseVersion: 1, values: { [columns[0].key]: long } }), chapter);
    expect(saved.status).toBe(200);
    expect(await saved.json()).toMatchObject({ id: ids.chapterId, version: 2 });

    const stale = await h.updateChapter(req("PATCH", { baseVersion: 1, storyDate: "x" }), chapter);
    expect(stale.status).toBe(409);
    expect(await error(stale)).toMatchObject({ code: "version_conflict", details: { currentVersion: 2 } });

    const full = await h.updateColumns(req("PATCH", { baseVersion: 2, columns: [] }), project);
    expect(full.status).toBe(409);
    expect(await error(full)).toMatchObject({ code: "column_not_empty", details: { chapters: 1 } });

    const empty = await h.updateChapter(req("PATCH", { baseVersion: 2 }), chapter);
    expect(empty.status).toBe(400);
    expect((await error(empty)).code).toBe("invalid_input");

    const read = await h.getOutline(req("GET"), project);
    expect(read.status).toBe(200);
    expect(read.headers.get("cache-control")).toBe("no-store");
    expect(await read.json()).toMatchObject({ columnsVersion: 2, chapters: [{ values: { [columns[0].key]: long } }] });

    const synopsis = await h.updateSynopsis(req("PATCH", { baseVersion: 1, synopsis: "s" }), ctx({ sceneId: ids.sceneId }));
    expect(await synopsis.json()).toEqual({ id: ids.sceneId, synopsis: "s", synopsisVersion: 2 });
  });
});
