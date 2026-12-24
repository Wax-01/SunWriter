import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { withUser } from "../db/with-user";
import { createManuscriptService } from "../manuscript/service";
import { createEntityHandlers } from "./http";
import { createEntityService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
afterAll(() => sql.end());

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const h = createEntityHandlers(createEntityService({ sql }), createSessionGuard(auth, { secureCookies: false }));

const ORIGIN = "http://localhost:3000";
let cookie = "";
let projectId = "";
let seriesId = "";
beforeAll(async () => {
  const { session, user } = await auth.register({
    email: `http-fichas-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  cookie = `sw_session=${session.token}`;
  projectId = (await createManuscriptService({ sql }).createProject(user.id, "Novela")).id;
  const [s] = await withUser(sql, user.id, (tx) =>
    tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga') RETURNING id`);
  seriesId = s.id;
});

function req(method: string, path: string, body?: unknown, opts: { cookie?: string | null; origin?: string | null } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const origin = opts.origin === undefined ? ORIGIN : opts.origin;
  if (origin) headers.origin = origin;
  const c = opts.cookie === undefined ? cookie : opts.cookie;
  if (c) headers.cookie = c;
  return new NextRequest(`${ORIGIN}${path}`, {
    method, headers, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
}
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });
const json = async (res: NextResponse) => res.json();

const create = (body: unknown) => h.createProjectEntity(req("POST", "/x", body), ctx({ projectId }));

describe("API de fichas y plantillas", () => {
  it("sin sesión: 401", async () => {
    const anon = { cookie: null };
    expect((await h.getTemplate(req("GET", "/x", undefined, anon), ctx({ kind: "character" }))).status).toBe(401);
    expect((await h.listProjectEntities(req("GET", "/x", undefined, anon), ctx({ projectId }))).status).toBe(401);
    expect((await h.createProjectEntity(req("POST", "/x", {}, anon), ctx({ projectId }))).status).toBe(401);
  });

  it("flujo completo: plantilla, ficha, edición, listados y borrado (UTF-8 incluido)", async () => {
    const label = "Año de nacimiento «según él» 🌅";
    const savedRes = await h.saveTemplate(
      req("PUT", "/x", { baseVersion: 0, fields: [{ label, type: "text" }] }), ctx({ kind: "character" }));
    expect(savedRes.status).toBe(200);
    const saved = await json(savedRes);
    expect(saved).toMatchObject({ kind: "character", version: 1, fields: [{ label, type: "text" }] });
    const key = saved.fields[0].key;
    const got = await h.getTemplate(req("GET", "/x"), ctx({ kind: "character" }));
    expect(got.headers.get("cache-control")).toBe("no-store");
    expect(await json(got)).toEqual(saved);

    const name = "Ñandú Peña 🐦";
    const created = await create({ kind: "character", name, extra: { [key]: "año cañón 🎉" } });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const ana = await json(created);
    expect(ana).toMatchObject({ name, extra: { [key]: "año cañón 🎉" }, version: 1, project_id: projectId });

    const patched = await h.updateEntity(req("PATCH", "/x", { baseVersion: 1, age: "30" }), ctx({ entityId: ana.id }));
    expect(patched.status).toBe(200);
    expect(await json(patched)).toMatchObject({ age: "30", name, version: 2 });
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: ana.id })))).toMatchObject({ version: 2 });

    const inSeries = await h.createSeriesEntity(req("POST", "/x", { kind: "place", name: "Abadía" }), ctx({ seriesId }));
    expect(inSeries.status).toBe(201);
    const series = await json(await h.listSeriesEntities(req("GET", "/x?kind=place"), ctx({ seriesId })));
    expect(series.entities.map((e: { name: string }) => e.name)).toEqual(["Abadía"]);
    const list = await json(await h.listProjectEntities(req("GET", "/x?kind=character"), ctx({ projectId })));
    expect(list.entities).toHaveLength(1);
    const available = await json(await h.listAvailableEntities(req("GET", "/x"), ctx({ projectId })));
    expect(available.entities).toMatchObject([{ id: ana.id, source: "project" }]); // el libro no está en la saga

    const deleted = await h.deleteEntity(req("DELETE", "/x"), ctx({ entityId: ana.id }));
    expect(deleted.status).toBe(204);
    expect((await h.getEntity(req("GET", "/x"), ctx({ entityId: ana.id }))).status).toBe(404);
  });

  it("las escrituras exigen el mismo origen (CSRF)", async () => {
    const entityId = (await json(await create({ kind: "place", name: "Faro" }))).id;
    for (const origin of [null, "https://otro-sitio.example"]) {
      const o = { origin };
      const results = await Promise.all([
        h.createProjectEntity(req("POST", "/x", { kind: "place", name: "x" }, o), ctx({ projectId })),
        h.createSeriesEntity(req("POST", "/x", { kind: "place", name: "x" }, o), ctx({ seriesId })),
        h.updateEntity(req("PATCH", "/x", { baseVersion: 1 }, o), ctx({ entityId })),
        h.deleteEntity(req("DELETE", "/x", undefined, o), ctx({ entityId })),
        h.saveTemplate(req("PUT", "/x", { baseVersion: 0, fields: [] }, o), ctx({ kind: "place" })),
      ]);
      expect(results.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    }
  });

  it("errores 400 y 409 con la forma { error: { code, message, details } }", async () => {
    const wrongKind = await create({ kind: "place", name: "x", age: "1" });
    expect(wrongKind.status).toBe(400);
    expect((await json(wrongKind)).error).toMatchObject({ code: "invalid_input", details: expect.any(Array) });

    const badExtra = await create({ kind: "place", name: "x", extra: { f_noexiste00: "1" } });
    expect(badExtra.status).toBe(400);
    expect((await json(badExtra)).error.code).toBe("invalid_extra");

    const badTemplate = await h.saveTemplate(
      req("PUT", "/x", { baseVersion: 0, fields: [{ key: "f_inventada0", label: "x", type: "text" }] }),
      ctx({ kind: "place" }));
    expect(badTemplate.status).toBe(400);
    expect((await json(badTemplate)).error.code).toBe("invalid_template");

    const port = await json(await create({ kind: "place", name: "Puerto" }));
    const patchPort = (body: unknown) => h.updateEntity(req("PATCH", "/x", body), ctx({ entityId: port.id }));
    const foreignField = await patchPort({ baseVersion: 1, age: "1" });
    expect(foreignField.status).toBe(400);
    expect((await json(foreignField)).error).toMatchObject({ code: "invalid_input", details: [{ field: "age" }] });

    const conflict = await patchPort({ baseVersion: 7, name: "y" });
    expect(conflict.status).toBe(409);
    expect((await json(conflict)).error).toMatchObject({ code: "version_conflict", details: { currentVersion: 1 } });

    const templateConflict = await h.saveTemplate(
      req("PUT", "/x", { baseVersion: 5, fields: [] }), ctx({ kind: "place" }));
    expect(templateConflict.status).toBe(409);
    expect((await json(templateConflict)).error.details).toEqual({ currentVersion: 0 });

    // Un número que no cabe en la columna no llega a la BD.
    expect((await patchPort({ baseVersion: 3_000_000_000 })).status).toBe(400);
    expect((await create("esto no es JSON")).status).toBe(400);
  });

  it("ids que no son UUID y tipos desconocidos en la ruta: 404; ?kind= inválido: 400", async () => {
    const bad = "1; DROP TABLE x";
    expect((await h.getEntity(req("GET", "/x"), ctx({ entityId: bad }))).status).toBe(404);
    expect((await h.listProjectEntities(req("GET", "/x"), ctx({ projectId: bad }))).status).toBe(404);
    expect((await h.listSeriesEntities(req("GET", "/x"), ctx({ seriesId: bad }))).status).toBe(404);
    expect((await h.getTemplate(req("GET", "/x"), ctx({ kind: "otro" }))).status).toBe(404);
    expect((await h.saveTemplate(req("PUT", "/x", {}), ctx({ kind: "otro" }))).status).toBe(404);
    for (const res of [
      await h.listProjectEntities(req("GET", "/x?kind=otro"), ctx({ projectId })),
      await h.listAvailableEntities(req("GET", "/x?kind="), ctx({ projectId })),
      await h.listSeriesEntities(req("GET", "/x?kind=otro"), ctx({ seriesId })),
    ]) {
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatchObject({ code: "invalid_input", details: [{ field: "kind" }] });
    }
  });

  it("PATCH sin campos y keys de extra mal formadas: 400 sin cambiar la ficha", async () => {
    const port = await json(await create({ kind: "place", name: "Muelle" }));
    for (const body of [
      { baseVersion: 1 }, { baseVersion: 1, extra: {} }, '{"baseVersion":1,"extra":{"__proto__":"x"}}',
    ]) {
      const res = await h.updateEntity(req("PATCH", "/x", body), ctx({ entityId: port.id }));
      expect(res.status).toBe(400);
      expect((await json(res)).error.code).toBe("invalid_input");
    }
    expect((await create('{"kind":"place","name":"x","extra":{"__proto__":"x"}}')).status).toBe(400);
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: port.id })))).toMatchObject({ version: 1 });
  });

  it("otro usuario registrado recibe 404 en lo ajeno, sin ningún dato en el cuerpo", async () => {
    const ana = await json(await create({ kind: "character", name: "Secreta" }));
    const { session } = await auth.register({
      email: `http-fichas-intrusa-${Date.now()}@example.com`, name: "Otra", password: "contraseña segura", ip: "local",
    });
    const other = { cookie: `sw_session=${session.token}` };
    const body = { kind: "character", name: "x" };
    const responses = [
      await h.getEntity(req("GET", "/x", undefined, other), ctx({ entityId: ana.id })),
      await h.updateEntity(req("PATCH", "/x", { baseVersion: 1, name: "Robada" }, other), ctx({ entityId: ana.id })),
      await h.deleteEntity(req("DELETE", "/x", undefined, other), ctx({ entityId: ana.id })),
      await h.listProjectEntities(req("GET", "/x", undefined, other), ctx({ projectId })),
      await h.listAvailableEntities(req("GET", "/x", undefined, other), ctx({ projectId })),
      await h.createProjectEntity(req("POST", "/x", body, other), ctx({ projectId })),
      await h.listSeriesEntities(req("GET", "/x", undefined, other), ctx({ seriesId })),
      await h.createSeriesEntity(req("POST", "/x", body, other), ctx({ seriesId })),
    ];
    const [ficha, libro, saga] = ["Ficha no encontrada.", "Libro no encontrado.", "Saga no encontrada."];
    const messages = [ficha, ficha, ficha, libro, libro, libro, saga, saga]; // en el orden de responses
    for (const [i, res] of responses.entries()) {
      expect(res.status).toBe(404);
      // Solo código y mensaje genérico: ni details (versión actual) ni datos de lo ajeno.
      expect(await json(res)).toEqual({ error: { code: "not_found", message: messages[i] } });
    }
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: ana.id })))).toEqual(ana);
  });

  it("GET /entities/[id]/scenes: escenas agrupadas por libro, 404 y 401", async () => {
    const ana = await json(await create({ kind: "character", name: "Ana de las Escenas" }));
    const manuscript = createManuscriptService({ sql });
    const { user } = (await auth.getSession(cookie.replace("sw_session=", "")))!;
    const chapter = await manuscript.createChapter(user.id, projectId, "Capítulo");
    const scene = await manuscript.createScene(user.id, chapter.id, "Escena");
    const content = { type: "doc", content: [{ type: "paragraph", content: [{ type: "mention", attrs: { id: ana.id, label: "Ana" } }] }] };
    await manuscript.saveContent(user.id, scene.id, { content, baseVersion: 1 });

    const res = await h.listEntityScenes(req("GET", "/x"), ctx({ entityId: ana.id }));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await json(res)).toEqual({
      entity: { id: ana.id, kind: "character", name: "Ana de las Escenas", project_id: projectId, series_id: null },
      books: [{
        id: projectId, title: "Novela",
        scenes: [{
          id: scene.id, title: "Escena", synopsis: "", chapter: { id: chapter.id, title: "Capítulo" },
          foundBy: ["mention"],
        }],
      }],
    });

    const none = await json(await create({ kind: "character", name: "Sin escenas" }));
    expect(await json(await h.listEntityScenes(req("GET", "/x"), ctx({ entityId: none.id })))).toMatchObject({ books: [] });

    expect((await h.listEntityScenes(req("GET", "/x", undefined, { cookie: null }), ctx({ entityId: ana.id }))).status).toBe(401);
    for (const entityId of ["no-es-uuid", "00000000-0000-4000-8000-000000000000"]) {
      const missing = await h.listEntityScenes(req("GET", "/x"), ctx({ entityId }));
      expect(missing.status).toBe(404);
    }

    const { session } = await auth.register({
      email: `http-fichas-escenas-${Date.now()}@example.com`, name: "Otra", password: "contraseña segura", ip: "local",
    });
    const foreign = await h.listEntityScenes(
      req("GET", "/x", undefined, { cookie: `sw_session=${session.token}` }), ctx({ entityId: ana.id }));
    expect(foreign.status).toBe(404);
    expect(await json(foreign)).toEqual({ error: { code: "not_found", message: "Ficha no encontrada." } });
  });

  it("apariciones: 429 con Retry-After y 503 si tarda demasiado", async () => {
    const port = await json(await create({ kind: "place", name: "Torre" }));
    const { session } = await auth.register({
      email: `http-fichas-limite-${Date.now()}@example.com`, name: "Otra", password: "contraseña segura", ip: "local",
    });
    const limited = createEntityHandlers(
      createEntityService({ sql, limit: { max: 1, windowSeconds: 3600 } }),
      createSessionGuard(auth, { secureCookies: false }));
    const ask = () => limited.listEntityScenes(
      req("GET", "/x", undefined, { cookie: `sw_session=${session.token}` }), ctx({ entityId: port.id }));
    expect((await ask()).status).toBe(404); // ajena: gasta igual
    const over = await ask();
    expect(over.status).toBe(429);
    expect(Number(over.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await json(over)).error.code).toBe("rate_limited");

    const quick = createEntityHandlers(
      createEntityService({ sql, timeoutMs: 200 }), createSessionGuard(auth, { secureCookies: false }));
    const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
    try {
      await owner.begin(async (tx) => {
        await tx`LOCK TABLE sunwriter.scenes IN ACCESS EXCLUSIVE MODE`;
        const slow = await quick.listEntityScenes(req("GET", "/x"), ctx({ entityId: port.id }));
        expect(slow.status).toBe(503);
        expect((await json(slow)).error.code).toBe("search_timeout");
      });
    } finally {
      await owner.end();
    }
  });

  it("cuerpo de más de 64 KB: 413", async () => {
    const res = await create({ kind: "place", name: "x", description: "x".repeat(70 * 1024) });
    expect(res.status).toBe(413);
  });
});
