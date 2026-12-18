import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { createManuscriptHandlers } from "./http";
import { createManuscriptService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const h = createManuscriptHandlers(createManuscriptService({ sql }), createSessionGuard(auth, { secureCookies: false }));

const ORIGIN = "http://localhost:3000";
let cookie = "";
beforeAll(async () => {
  const { session } = await auth.register({
    email: `http-manuscrito-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  cookie = `sw_session=${session.token}`;
});

function req(method: string, path: string, body?: unknown, opts: { cookie?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: ORIGIN };
  const c = opts.cookie === undefined ? cookie : opts.cookie;
  if (c) headers.cookie = c;
  return new NextRequest(`${ORIGIN}${path}`, {
    method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });
const json = async (res: NextResponse) => res.json();

describe("API del manuscrito", () => {
  it("sin sesión: 401", async () => {
    const res = await h.listProjects(req("GET", "/api/projects", undefined, { cookie: null }));
    expect(res.status).toBe(401);
  });

  it("flujo completo: libro, capítulo, escena, autoguardado y conflicto", async () => {
    const created = await h.createProject(req("POST", "/api/projects", { title: "  Mi novela  " }));
    expect(created.status).toBe(201);
    const project = await json(created);
    expect(project.title).toBe("Mi novela");

    const chapter = await json(await h.createChapter(req("POST", "/x", { title: "Uno" }), ctx({ projectId: project.id })));
    const scene = await json(await h.createScene(req("POST", "/x", {}), ctx({ chapterId: chapter.id })));

    const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Hola mundo" }] }] };
    const saved = await h.saveContent(req("PUT", "/x", { content, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    expect(saved.status).toBe(200);
    expect(await json(saved)).toMatchObject({ version: 2, wordCount: 2 });

    const conflict = await h.saveContent(req("PUT", "/x", { content, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    expect(conflict.status).toBe(409);
    expect((await json(conflict)).error).toMatchObject({ code: "version_conflict", details: { currentVersion: 2 } });

    const outline = await h.getOutline(req("GET", "/x"), ctx({ projectId: project.id }));
    expect(outline.headers.get("cache-control")).toBe("no-store");
    expect((await json(outline)).chapters[0].scenes[0]).toMatchObject({ id: scene.id, word_count: 2 });
  });

  it("conserva tildes, eñes y emojis (UTF-8) en títulos y contenido", async () => {
    const title = "Capítulo Ñandú — «años» 🌅";
    const project = await json(await h.createProject(req("POST", "/api/projects", { title })));
    expect(project.title).toBe(title);
    const chapter = await json(await h.createChapter(req("POST", "/x", { title }), ctx({ projectId: project.id })));
    const scene = await json(await h.createScene(req("POST", "/x", {}), ctx({ chapterId: chapter.id })));
    const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: title }] }] };
    await h.saveContent(req("PUT", "/x", { content, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    const outline = await json(await h.getOutline(req("GET", "/x"), ctx({ projectId: project.id })));
    expect(outline.chapters[0].title).toBe(title);
    const sceneBack = await json(await h.getScene(req("GET", "/x"), ctx({ sceneId: scene.id })));
    expect(sceneBack.content.content[0].content[0].text).toBe(title);
  });

  it("mover con una vista desactualizada: 409 stale_move en escenas y capítulos", async () => {
    const project = await json(await h.createProject(req("POST", "/api/projects", { title: "Orden" })));
    const newChapter = async (title: string) =>
      json(await h.createChapter(req("POST", "/x", { title }), ctx({ projectId: project.id })));
    const [ch1, ch2] = [await newChapter("I"), await newChapter("II")];
    await newChapter("III");
    const newScene = async (title: string) =>
      json(await h.createScene(req("POST", "/x", { title }), ctx({ chapterId: ch1.id })));
    const [a, b] = [await newScene("a"), await newScene("b")];
    await newScene("c");

    const staleScene = await h.moveScene(req("POST", "/x", { afterId: b.id }), ctx({ sceneId: a.id }));
    expect(staleScene.status).toBe(409);
    expect((await json(staleScene)).error.code).toBe("stale_move");

    const valid = await h.moveScene(req("POST", "/x", { beforeId: a.id }), ctx({ sceneId: b.id }));
    expect(valid.status).toBe(200);

    const staleChapter = await h.moveChapter(req("POST", "/x", { afterId: ch2.id }), ctx({ chapterId: ch1.id }));
    expect(staleChapter.status).toBe(409);
    expect((await json(staleChapter)).error.code).toBe("stale_move");

    const outline = await json(await h.getOutline(req("GET", "/x"), ctx({ projectId: project.id })));
    expect(outline.chapters.map((c: { title: string }) => c.title)).toEqual(["I", "II", "III"]);
    expect(outline.chapters[0].scenes.map((s: { title: string }) => s.title)).toEqual(["b", "a", "c"]);
  });

  it("un id que no es UUID da 404 sin llegar a la BD", async () => {
    const res = await h.getScene(req("GET", "/api/scenes/123"), ctx({ sceneId: "123; DROP TABLE x" }));
    expect(res.status).toBe(404);
  });

  it("rechaza cuerpos demasiado grandes (413) y documentos inválidos (400)", async () => {
    const project = await json(await h.createProject(req("POST", "/api/projects", { title: "Grande" })));
    const chapter = await json(await h.createChapter(req("POST", "/x", {}), ctx({ projectId: project.id })));
    const scene = await json(await h.createScene(req("POST", "/x", {}), ctx({ chapterId: chapter.id })));

    const huge = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(3 * 1024 * 1024) }] }] };
    const tooBig = await h.saveContent(req("PUT", "/x", { content: huge, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    expect(tooBig.status).toBe(413);

    const invalid = await h.saveContent(req("PUT", "/x", { content: { type: "nope" }, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    expect(invalid.status).toBe(400);
    expect((await json(invalid)).error.code).toBe("invalid_document");
  });

  it("menciones inválidas al guardar y restaurar: 200 con ignoredMentions, nunca 500", async () => {
    const project = await json(await h.createProject(req("POST", "/api/projects", { title: "Menciones" })));
    const chapter = await json(await h.createChapter(req("POST", "/x", {}), ctx({ projectId: project.id })));
    const scene = await json(await h.createScene(req("POST", "/x", {}), ctx({ chapterId: chapter.id })));
    const missing = "00000000-0000-4000-8000-000000000000";
    const m = (id: unknown) => ({ type: "mention", attrs: { id, label: "X" } });
    const content = { type: "doc", content: [{ type: "paragraph", content: [m(missing), m("zzz"), m(7), { type: "mention" }] }] };

    const saved = await h.saveContent(req("PUT", "/x", { content, baseVersion: 1 }), ctx({ sceneId: scene.id }));
    expect(saved.status).toBe(200);
    expect(await json(saved)).toMatchObject({ version: 2, ignoredMentions: [missing, "zzz"] });

    const manual = await json(await h.createVersion(req("POST", "/x", {}), ctx({ sceneId: scene.id })));
    const restored = await h.restoreVersion(
      req("POST", "/x", { baseVersion: 2 }), ctx({ sceneId: scene.id, versionId: manual.id }));
    expect(restored.status).toBe(200);
    expect(await json(restored)).toMatchObject({ version: 3, ignoredMentions: [missing, "zzz"] });
  });

  it("las escrituras exigen el mismo origen (CSRF)", async () => {
    const r = req("POST", "/api/projects", { title: "x" });
    r.headers.set("origin", "https://otro-sitio.example");
    expect((await h.createProject(r)).status).toBe(403);
  });
});
