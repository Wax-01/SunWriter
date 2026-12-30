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

describe("API de la papelera", () => {
  const post = (path = "/x", opts: { cookie?: string | null } = {}) => req("POST", path, undefined, opts);

  /** Libro con un capítulo "I" y tres escenas. */
  async function seed() {
    const project = await json(await h.createProject(req("POST", "/api/projects", { title: "Papelera" })));
    const chapter = await json(await h.createChapter(req("POST", "/x", { title: "I" }), ctx({ projectId: project.id })));
    const scenes = [];
    for (const title of ["a", "b", "c"]) {
      scenes.push(await json(await h.createScene(req("POST", "/x", { title }), ctx({ chapterId: chapter.id }))));
    }
    return { project, chapter, scenes };
  }
  const titles = async (projectId: string) =>
    (await json(await h.getOutline(req("GET", "/x"), ctx({ projectId })))).chapters.map(
      (c: { title: string; scenes: { title: string }[] }) => [c.title, c.scenes.map((s) => s.title)]);

  it("DELETE de una escena responde 200 con id, deletedAt y restorableUntil, y la escena desaparece", async () => {
    const { project, scenes: [a] } = await seed();
    const res = await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: a.id }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = await json(res);
    expect(body).toEqual({ id: a.id, deletedAt: expect.any(String), restorableUntil: expect.any(String) });
    expect(Date.parse(body.restorableUntil) - Date.parse(body.deletedAt)).toBe(7 * 24 * 60 * 60 * 1000);
    expect((await h.getScene(req("GET", "/x"), ctx({ sceneId: a.id }))).status).toBe(404);
    expect(await titles(project.id)).toEqual([["I", ["b", "c"]]]);
    // Borrar otra vez: 404.
    expect((await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: a.id }))).status).toBe(404);
  });

  it("DELETE de un capítulo trae sceneIds, y restaurar devuelve el capítulo y esas escenas", async () => {
    const { project, chapter, scenes: [a, b, c] } = await seed();
    await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: b.id })); // antes: no vuelve con el capítulo
    const del = await json(await h.deleteChapter(req("DELETE", "/x"), ctx({ chapterId: chapter.id })));
    expect(del).toMatchObject({ id: chapter.id, sceneIds: [a.id, c.id] });
    expect(await titles(project.id)).toEqual([]);

    const res = await h.restoreChapter(post(), ctx({ chapterId: chapter.id }));
    expect(res.status).toBe(200);
    expect(await json(res)).toEqual({ id: chapter.id, position: chapter.position, sceneIds: [a.id, c.id] });
    expect(await titles(project.id)).toEqual([["I", ["a", "c"]]]);

    const scene = await h.restoreScene(post(), ctx({ sceneId: b.id }));
    expect(scene.status).toBe(200);
    expect(await json(scene)).toEqual({ id: b.id, chapterId: chapter.id, position: b.position });
    expect(await titles(project.id)).toEqual([["I", ["a", "b", "c"]]]);
  });

  it("restaurar una escena con el capítulo borrado: 409 chapter_deleted; algo no borrado o inexistente: 404", async () => {
    const { chapter, scenes: [a] } = await seed();
    expect((await h.restoreScene(post(), ctx({ sceneId: a.id }))).status).toBe(404); // no está borrada
    expect((await h.restoreChapter(post(), ctx({ chapterId: chapter.id }))).status).toBe(404);
    await h.deleteChapter(req("DELETE", "/x"), ctx({ chapterId: chapter.id }));
    const res = await h.restoreScene(post(), ctx({ sceneId: a.id }));
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe("chapter_deleted");
    expect((await h.restoreScene(post(), ctx({ sceneId: "no-es-uuid" }))).status).toBe(404);
    expect((await h.restoreChapter(post(), ctx({ chapterId: "00000000-0000-4000-8000-000000000000" }))).status).toBe(404);
  });

  it("GET de la papelera lista lo borrado del libro con la forma acordada", async () => {
    const { project, chapter, scenes: [a, b] } = await seed();
    await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: a.id }));
    await h.deleteChapter(req("DELETE", "/x"), ctx({ chapterId: chapter.id }));
    const res = await h.listTrash(req("GET", "/x"), ctx({ projectId: project.id }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const iso = expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/);
    expect(await json(res)).toEqual({
      chapters: [{
        id: chapter.id, title: "I", deletedAt: iso, restorableUntil: iso,
        scenes: [{ id: b.id, title: "b" }, { id: expect.any(String), title: "c" }],
      }],
      scenes: [{
        id: a.id, title: "a", deletedAt: iso, restorableUntil: iso, chapter: { id: chapter.id, title: "I", deleted: true },
      }],
    });
  });

  it("sin sesión: 401 en borrar, restaurar y la papelera; las escrituras exigen el mismo origen", async () => {
    const { project, chapter, scenes: [a] } = await seed();
    const anon = { cookie: null };
    expect((await h.deleteScene(req("DELETE", "/x", undefined, anon), ctx({ sceneId: a.id }))).status).toBe(401);
    expect((await h.restoreScene(post("/x", anon), ctx({ sceneId: a.id }))).status).toBe(401);
    expect((await h.restoreChapter(post("/x", anon), ctx({ chapterId: chapter.id }))).status).toBe(401);
    expect((await h.listTrash(req("GET", "/x", undefined, anon), ctx({ projectId: project.id }))).status).toBe(401);

    await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: a.id }));
    const crossSite = post();
    crossSite.headers.set("origin", "https://otro-sitio.example");
    expect((await h.restoreScene(crossSite, ctx({ sceneId: a.id }))).status).toBe(403);
    expect(await titles(project.id)).toEqual([["I", ["b", "c"]]]); // no se restauró
  });

  it("otro usuario recibe 404 al borrar, restaurar, listar la papelera y leer lo borrado", async () => {
    const { project, chapter, scenes: [a, b] } = await seed();
    await h.deleteScene(req("DELETE", "/x"), ctx({ sceneId: a.id }));
    const { session } = await auth.register({
      email: `http-papelera-${Date.now()}@example.com`, name: "Intrusa", password: "contraseña segura", ip: "local",
    });
    const other = { cookie: `sw_session=${session.token}` };
    expect((await h.deleteScene(req("DELETE", "/x", undefined, other), ctx({ sceneId: b.id }))).status).toBe(404);
    expect((await h.deleteChapter(req("DELETE", "/x", undefined, other), ctx({ chapterId: chapter.id }))).status).toBe(404);
    expect((await h.restoreScene(post("/x", other), ctx({ sceneId: a.id }))).status).toBe(404);
    expect((await h.listTrash(req("GET", "/x", undefined, other), ctx({ projectId: project.id }))).status).toBe(404);
    expect((await h.getScene(req("GET", "/x", undefined, other), ctx({ sceneId: a.id }))).status).toBe(404);
    // Nada cambió para su dueña.
    expect((await json(await h.listTrash(req("GET", "/x"), ctx({ projectId: project.id })))).scenes).toHaveLength(1);
    expect(await titles(project.id)).toEqual([["I", ["b", "c"]]]);
  });
});

describe("API de capítulos: numeración, descripción y formato de los títulos", () => {
  const newProject = async (title = "Capítulos") => json(await h.createProject(req("POST", "/api/projects", { title })));
  const newChapter = async (projectId: string, body: object = {}) =>
    json(await h.createChapter(req("POST", "/x", body), ctx({ projectId })));
  const outlineOf = async (projectId: string) => json(await h.getOutline(req("GET", "/x"), ctx({ projectId })));
  const patchBook = (projectId: string, body: object, opts?: { cookie?: string | null }) =>
    h.renameProject(req("PATCH", "/x", body, opts), ctx({ projectId }));
  const style = { titleFont: "geist", titleSize: "large", titleAlign: "right" };
  const stored = { title_font: "geist", title_size: "large", title_align: "right" };

  it("el libro nuevo no tiene numeración elegida y pide la descripción; el PATCH cambia solo lo que viene", async () => {
    const project = await newProject();
    expect(project).toMatchObject({ chapter_numbering: null, ask_chapter_description: true });

    const patch = async (body: object) => json(await h.renameProject(req("PATCH", "/x", body), ctx({ projectId: project.id })));
    expect(await patch({ chapterNumbering: "roman" }))
      .toMatchObject({ title: "Capítulos", chapter_numbering: "roman", ask_chapter_description: true });
    for (const chapterNumbering of ["arabic_plain", "roman_plain", "roman"]) {
      expect(await patch({ chapterNumbering })).toMatchObject({ chapter_numbering: chapterNumbering });
    }
    expect(await patch({ askChapterDescription: false }))
      .toMatchObject({ chapter_numbering: "roman", ask_chapter_description: false });
    expect(await patch({ title: "Otro" })).toMatchObject({ title: "Otro", chapter_numbering: "roman" });
    for (const body of [{}, { chapterNumbering: "griegos" }, { title: "" }]) {
      expect((await h.renameProject(req("PATCH", "/x", body), ctx({ projectId: project.id }))).status).toBe(400);
    }
  });

  it("la descripción y «sin número» se guardan sin tocar el título, y el formato se puede quitar", async () => {
    const project = await newProject();
    const chapter = await newChapter(project.id, { title: "La llegada", description: "  Llega\nel barco  " });
    expect(chapter).toMatchObject({ description: "Llega\nel barco", numbered: true });

    const patch = (body: object) => h.renameChapter(req("PATCH", "/x", body), ctx({ chapterId: chapter.id }));
    expect(await json(await patch({ numbered: false })))
      .toMatchObject({ title: "La llegada", description: "Llega\nel barco", numbered: false });
    expect(await json(await patch({ description: "" }))).toMatchObject({ title: "La llegada", description: "", numbered: false });
    // El formato ya no es del capítulo: solo, no es un cambio.
    for (const body of [{}, { description: "x".repeat(2001) }, { titleFont: "geist" }]) {
      expect((await patch(body)).status).toBe(400);
    }
    expect((await patch({ description: "x".repeat(2000) })).status).toBe(200);
  });

  it("el formato de los títulos es del libro: se cambia por partes y se puede quitar", async () => {
    const project = await newProject();
    expect(project).toMatchObject({ title_font: null, title_size: null, title_align: null });

    expect(await json(await patchBook(project.id, style))).toMatchObject({ title: "Capítulos", ...stored });
    expect(await json(await patchBook(project.id, { titleFont: null })))
      .toMatchObject({ title_font: null, title_size: "large", title_align: "right" });
    expect((await outlineOf(project.id)).project).toMatchObject({ title_font: null, title_size: "large" });
    for (const body of [{ titleFont: "comic" }, { titleSize: 3 }, { titleAlign: "justify" }]) {
      expect((await patchBook(project.id, body)).status).toBe(400);
    }
  });

  it("el modo sin escenas se cambia en la ruta del libro; un valor no válido es 400 y un libro ajeno, 404", async () => {
    const project = await newProject();
    expect(project).toMatchObject({ without_scenes: false });
    expect(await json(await patchBook(project.id, { withoutScenes: true })))
      .toMatchObject({ title: "Capítulos", without_scenes: true });
    for (const body of [{ withoutScenes: "sí" }, { withoutScenes: null }]) {
      expect((await patchBook(project.id, body)).status).toBe(400);
    }
    const { session } = await auth.register({
      email: `http-modo-${Date.now()}@example.com`, name: "Intrusa", password: "contraseña segura", ip: "local",
    });
    const other = { cookie: `sw_session=${session.token}` };
    expect((await patchBook(project.id, { withoutScenes: false }, other)).status).toBe(404);
    expect((await outlineOf(project.id)).project.without_scenes).toBe(true);
  });

  it("otro usuario recibe 404 y no cambia nada; sin sesión, 401; otro origen, 403", async () => {
    const project = await newProject();
    const chapter = await newChapter(project.id);
    const { session } = await auth.register({
      email: `http-capitulos-${Date.now()}@example.com`, name: "Intrusa", password: "contraseña segura", ip: "local",
    });
    const other = { cookie: `sw_session=${session.token}` };
    const attempts = (opts: { cookie?: string | null }) => [
      patchBook(project.id, { chapterNumbering: "none", ...style }, opts),
      h.renameChapter(req("PATCH", "/x", { description: "robada" }, opts), ctx({ chapterId: chapter.id })),
    ];
    expect((await Promise.all(attempts(other))).map((r) => r.status)).toEqual([404, 404]);
    expect((await Promise.all(attempts({ cookie: null }))).map((r) => r.status)).toEqual([401, 401]);
    const crossSite = req("PATCH", "/x", style);
    crossSite.headers.set("origin", "https://otro-sitio.example");
    expect((await h.renameProject(crossSite, ctx({ projectId: project.id }))).status).toBe(403);

    const after = await outlineOf(project.id);
    expect(after.project).toMatchObject({ chapter_numbering: null, title_font: null, title_size: null, title_align: null });
    expect(after.chapters[0]).toMatchObject({ description: "" });
  });
});
