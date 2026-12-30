import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesService } from "../series/service";
import { createEntityHandlers } from "./http";
import { createEntitySchema } from "./schemas";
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
let groupId = "";
let sagaGroupId = "";
beforeAll(async () => {
  const { session, user } = await auth.register({
    email: `http-fichas-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  cookie = `sw_session=${session.token}`;
  projectId = (await createManuscriptService({ sql }).createProject(user.id, "Novela")).id;
  seriesId = (await createSeriesService({ sql }).createSeries(user.id, "Saga")).id;
  const service = createEntityService({ sql });
  groupId = (await service.listProjectGroups(user.id, projectId))[0].id;
  sagaGroupId = (await service.listSeriesGroups(user.id, seriesId))[0].id;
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

/** Alta en el grupo "Personajes" del libro, salvo que el cuerpo diga otra cosa. */
const create = (body: unknown) => h.createProjectEntity(
  req("POST", "/x", typeof body === "string" ? body : { groupId, ...(body as object) }), ctx({ projectId }));

const register = async (tag: string) => {
  const { session } = await auth.register({
    email: `http-fichas-${tag}-${Date.now()}@example.com`, name: "Otra", password: "contraseña segura", ip: "local",
  });
  return { cookie: `sw_session=${session.token}` };
};

describe("API de fichas, grupos y tipos", () => {
  it("sin sesión: 401", async () => {
    const anon = { cookie: null };
    expect((await h.listProjectGroups(req("GET", "/x", undefined, anon), ctx({ projectId }))).status).toBe(401);
    expect((await h.listProjectEntities(req("GET", "/x", undefined, anon), ctx({ projectId }))).status).toBe(401);
    expect((await h.createProjectEntity(req("POST", "/x", {}, anon), ctx({ projectId }))).status).toBe(401);
  });

  it("flujo completo: grupo, plantilla, tipo, ficha, listados, uso y borrado (UTF-8 incluido)", async () => {
    const made = await h.createProjectGroup(req("POST", "/x", { name: "Naves 🚀" }), ctx({ projectId }));
    expect(made.status).toBe(201);
    const ships = await json(made);
    expect(ships).toMatchObject({ name: "Naves 🚀", builtin: null, fields: [], types: [], version: 1 });

    const label = "Año de nacimiento «según él» 🌅";
    const savedRes = await h.updateGroup(
      req("PATCH", "/x", { baseVersion: 1, fields: [{ label, type: "text" }] }), ctx({ groupId: ships.id }));
    expect(savedRes.status).toBe(200);
    const saved = await json(savedRes);
    expect(saved).toMatchObject({ version: 2, fields: [{ label, type: "text" }] });
    const key = saved.fields[0].key;

    const typeRes = await h.createType(req("POST", "/x", { name: "Carguero" }), ctx({ groupId: ships.id }));
    expect(typeRes.status).toBe(201);
    const type = await json(typeRes);
    const renamedType = await h.updateType(
      req("PATCH", "/x", { baseVersion: 1, name: "Mercante" }), ctx({ typeId: type.id }));
    expect(await json(renamedType)).toMatchObject({ name: "Mercante", version: 2 });

    const name = "Ñandú Peña 🐦";
    const created = await create({ groupId: ships.id, typeId: type.id, name, extra: { [key]: "año cañón 🎉" } });
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const ship = await json(created);
    expect(ship).toMatchObject({
      name, group_id: ships.id, type_id: type.id, extra: { [key]: "año cañón 🎉" }, surplus: [], version: 1,
      project_id: projectId,
    });

    const list = await h.listProjectEntities(req("GET", `/x?groupId=${ships.id}`), ctx({ projectId }));
    expect(list.headers.get("cache-control")).toBe("no-store");
    expect((await json(list)).entities).toEqual([ship]);
    const usage = await json(await h.getGroupUsage(req("GET", "/x"), ctx({ groupId: ships.id })));
    expect(usage).toEqual({ entities: 1, types: { [type.id]: 1 }, fields: { [key]: 1 } });
    expect(await json(await h.getGroup(req("GET", "/x"), ctx({ groupId: ships.id })))).toMatchObject({ types: [{}] });

    const order = await json(await h.moveGroup(
      req("POST", "/x", { beforeId: groupId }), ctx({ groupId: ships.id })));
    expect(order.groups.map((g: { id: string }) => g.id).slice(0, 2)).toEqual([ships.id, groupId]);
    const second = await json(await h.createType(req("POST", "/x", { name: "Nodriza" }), ctx({ groupId: ships.id })));
    const movedType = await h.moveType(req("POST", "/x", { beforeId: type.id }), ctx({ typeId: second.id }));
    expect((await json(movedType)).types.map((t: { name: string }) => t.name)).toEqual(["Nodriza", "Mercante"]);

    expect((await h.deleteType(req("DELETE", "/x"), ctx({ typeId: type.id }))).status).toBe(204);
    const full = await h.deleteGroup(req("DELETE", "/x"), ctx({ groupId: ships.id }));
    expect(full.status).toBe(409);
    expect((await json(full)).error).toMatchObject({ code: "group_not_empty", details: { entityCount: 1 } });
    expect((await h.deleteGroup(req("DELETE", `/x?moveTo=${groupId}`), ctx({ groupId: ships.id }))).status).toBe(204);
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: ship.id }))))
      .toMatchObject({ group_id: groupId, type_id: null, surplus: [{ key, label }] });
    expect((await h.deleteEntity(req("DELETE", "/x"), ctx({ entityId: ship.id }))).status).toBe(204);
    expect((await h.getEntity(req("GET", "/x"), ctx({ entityId: ship.id }))).status).toBe(404);
  });

  it("fichas y grupos de una saga, y copiar los de otro libro", async () => {
    const inSeries = await h.createSeriesEntity(
      req("POST", "/x", { name: "Abadía", groupId: sagaGroupId }), ctx({ seriesId }));
    expect(inSeries.status).toBe(201);
    const series = await json(await h.listSeriesEntities(req("GET", "/x"), ctx({ seriesId })));
    expect(series.entities.map((e: { name: string }) => e.name)).toEqual(["Abadía"]);

    const made = await h.createSeriesGroup(req("POST", "/x", { name: "Reinos" }), ctx({ seriesId }));
    expect(made.status).toBe(201);
    const groups = await json(await h.listSeriesGroups(req("GET", "/x"), ctx({ seriesId })));
    expect(groups.groups.map((g: { name: string | null }) => g.name)).toEqual([null, "Reinos"]);

    // El libro no está en la saga: sus grupos son otros, y puede copiar los de otro libro.
    const other = await json(await h.listProjectGroups(req("GET", "/x"), ctx({ projectId })));
    expect(other.groups.map((g: { name: string | null }) => g.name)).not.toContain("Reinos");
    const copied = await h.copyProjectGroups(req("POST", "/x", { fromProjectId: projectId }), ctx({ projectId }));
    expect(copied.status).toBe(200);
    expect((await json(copied)).groups).toEqual(other.groups);
  });

  it("las escrituras exigen el mismo origen (CSRF)", async () => {
    const entityId = (await json(await create({ name: "Faro" }))).id;
    const type = await json(await h.createType(req("POST", "/x", { name: "CSRF" }), ctx({ groupId })));
    const id = "00000000-0000-4000-8000-000000000000";
    for (const origin of [null, "https://otro-sitio.example"]) {
      const o = { origin };
      const body = { name: "x", groupId };
      const results = await Promise.all([
        h.createProjectEntity(req("POST", "/x", body, o), ctx({ projectId })),
        h.createSeriesEntity(req("POST", "/x", body, o), ctx({ seriesId })),
        h.updateEntity(req("PATCH", "/x", { baseVersion: 1 }, o), ctx({ entityId })),
        h.deleteEntity(req("DELETE", "/x", undefined, o), ctx({ entityId })),
        h.createProjectGroup(req("POST", "/x", { name: "x" }, o), ctx({ projectId })),
        h.createSeriesGroup(req("POST", "/x", { name: "x" }, o), ctx({ seriesId })),
        h.copyProjectGroups(req("POST", "/x", { fromProjectId: projectId }, o), ctx({ projectId })),
        h.updateGroup(req("PATCH", "/x", {}, o), ctx({ groupId })),
        h.deleteGroup(req("DELETE", "/x", undefined, o), ctx({ groupId })),
        h.moveGroup(req("POST", "/x", {}, o), ctx({ groupId })),
        h.createType(req("POST", "/x", { name: "x" }, o), ctx({ groupId })),
        h.updateType(req("PATCH", "/x", {}, o), ctx({ typeId: type.id })),
        h.moveType(req("POST", "/x", {}, o), ctx({ typeId: id })),
        h.deleteType(req("DELETE", "/x", undefined, o), ctx({ typeId: type.id })),
      ]);
      expect(results.map((r) => r.status)).toEqual(results.map(() => 403));
    }
  });

  it("errores 400 y 409 con la forma { error: { code, message, details } }", async () => {
    const error = async (res: NextResponse) => [res.status, (await json(res)).error];

    expect(await error(await create({ name: "x", age: "1" })))
      .toMatchObject([400, { code: "invalid_input", details: expect.any(Array) }]);
    expect(await error(await create({ name: "x", extra: { f_noexiste00: "1" } })))
      .toMatchObject([400, { code: "invalid_extra" }]);
    expect(await error(await h.updateGroup(
      req("PATCH", "/x", { baseVersion: 1, fields: [{ key: "f_inventada0", label: "x", type: "text" }] }),
      ctx({ groupId })))).toMatchObject([400, { code: "invalid_template" }]);
    expect(await error(await h.createProjectGroup(req("POST", "/x", { name: "Characters" }), ctx({ projectId }))))
      .toMatchObject([409, { code: "duplicate_name" }]);
    expect(await error(await h.updateGroup(req("PATCH", "/x", { baseVersion: 9, name: "y" }), ctx({ groupId }))))
      .toMatchObject([409, { code: "version_conflict", details: { currentVersion: 1 } }]);

    const port = await json(await create({ name: "Puerto" }));
    const patchPort = (body: unknown) => h.updateEntity(req("PATCH", "/x", body), ctx({ entityId: port.id }));
    expect(await error(await patchPort({ baseVersion: 7, name: "y" })))
      .toMatchObject([409, { code: "version_conflict", details: { currentVersion: 1 } }]);
    // Un número que no cabe en la columna no llega a la BD.
    expect((await patchPort({ baseVersion: 3_000_000_000 })).status).toBe(400);
    expect((await create("esto no es JSON")).status).toBe(400);
  });

  it("el último grupo no se borra, y se avisa de los límites", async () => {
    const other = await register("limites");
    const { user } = (await auth.getSession(other.cookie.replace("sw_session=", "")))!;
    const book = (await createManuscriptService({ sql }).createProject(user.id, "Otra")).id;
    const [only] = (await json(await h.listProjectGroups(req("GET", "/x", undefined, other), ctx({ projectId: book })))).groups;
    const last = await h.deleteGroup(req("DELETE", "/x", undefined, other), ctx({ groupId: only.id }));
    expect(last.status).toBe(409);
    expect((await json(last)).error.code).toBe("last_group");

    let res!: NextResponse;
    for (let i = 0; i < 20; i++) {
      res = await h.createProjectGroup(req("POST", "/x", { name: `g${i}` }, other), ctx({ projectId: book }));
    }
    expect(res.status).toBe(409);
    expect((await json(res)).error).toMatchObject({ code: "limit_reached", details: { limit: "groups", max: 20 } });
  });

  it("ids que no son UUID en la ruta: 404; ?groupId= y ?moveTo= inválidos: 400", async () => {
    const bad = "1; DROP TABLE x";
    for (const res of [
      await h.getEntity(req("GET", "/x"), ctx({ entityId: bad })),
      await h.listProjectEntities(req("GET", "/x"), ctx({ projectId: bad })),
      await h.listSeriesEntities(req("GET", "/x"), ctx({ seriesId: bad })),
      await h.listProjectGroups(req("GET", "/x"), ctx({ projectId: bad })),
      await h.getGroup(req("GET", "/x"), ctx({ groupId: bad })),
      await h.getGroupUsage(req("GET", "/x"), ctx({ groupId: bad })),
      await h.deleteType(req("DELETE", "/x"), ctx({ typeId: bad })),
    ]) expect(res.status).toBe(404);
    for (const [field, res] of [
      ["groupId", await h.listProjectEntities(req("GET", "/x?groupId=otro"), ctx({ projectId }))],
      ["groupId", await h.listSeriesEntities(req("GET", "/x?groupId="), ctx({ seriesId }))],
      ["moveTo", await h.deleteGroup(req("DELETE", "/x?moveTo=otro"), ctx({ groupId }))],
    ] as const) {
      expect(res.status).toBe(400);
      expect((await json(res)).error).toMatchObject({ code: "invalid_input", details: [{ field }] });
    }
  });

  it("un id ajeno en el cuerpo o la consulta responde lo mismo que uno inexistente, sin tocar nada", async () => {
    const other = await register("cuerpo");
    const { user } = (await auth.getSession(other.cookie.replace("sw_session=", "")))!;
    const theirBook = (await createManuscriptService({ sql }).createProject(user.id, "Suya")).id;
    const service = createEntityService({ sql });
    const [mine] = await service.listProjectGroups(user.id, theirBook);
    await service.createProjectGroup(user.id, theirBook, "Segundo");
    const theirType = await service.createType(user.id, mine.id, "Suyo");
    const entity = await service.createProjectEntity(user.id, theirBook, createEntitySchema.parse({
      name: "Suya", groupId: mine.id,
    }));
    const myType = await json(await h.createType(req("POST", "/x", { name: "Mío" }), ctx({ groupId })));
    const before = [await service.listProjectGroups(user.id, theirBook), await service.getEntity(user.id, entity.id)];

    // La otra cuenta usa, en lo suyo, ids de la primera.
    const post = (body: unknown, method = "POST") => req(method, "/x", body, other);
    const book = ctx({ projectId: theirBook });
    const patch = (body: object) =>
      h.updateEntity(post({ baseVersion: 1, ...body }, "PATCH"), ctx({ entityId: entity.id }));
    const cases: [string, number, string, (id: string) => Promise<NextResponse>, string][] = [
      ["?groupId", 404, "not_found",
        (id) => h.listProjectEntities(req("GET", `/x?groupId=${id}`, undefined, other), book), groupId],
      ["?moveTo", 404, "not_found",
        (id) => h.deleteGroup(req("DELETE", `/x?moveTo=${id}`, undefined, other), ctx({ groupId: mine.id })), groupId],
      ["alta groupId", 404, "not_found",
        (id) => h.createProjectEntity(post({ name: "x", groupId: id }), book), groupId],
      ["alta typeId", 404, "not_found",
        (id) => h.createProjectEntity(post({ name: "x", groupId: mine.id, typeId: id }), book), myType.id],
      ["PATCH groupId", 404, "not_found", (id) => patch({ groupId: id }), groupId],
      ["PATCH typeId", 404, "not_found", (id) => patch({ typeId: id }), myType.id],
      ["fromProjectId", 404, "not_found",
        (id) => h.copyProjectGroups(post({ fromProjectId: id }), book), projectId],
      ["grupo afterId", 400, "invalid_move",
        (id) => h.moveGroup(post({ afterId: id }), ctx({ groupId: mine.id })), groupId],
      ["grupo beforeId", 400, "invalid_move",
        (id) => h.moveGroup(post({ beforeId: id }), ctx({ groupId: mine.id })), groupId],
      ["tipo afterId", 400, "invalid_move",
        (id) => h.moveType(post({ afterId: id }), ctx({ typeId: theirType.id })), myType.id],
      ["tipo beforeId", 400, "invalid_move",
        (id) => h.moveType(post({ beforeId: id }), ctx({ typeId: theirType.id })), myType.id],
    ];
    for (const [label, status, code, call, foreignId] of cases) {
      const answers = [];
      for (const id of [foreignId, "00000000-0000-4000-8000-000000000000"]) {
        const res = await call(id);
        answers.push({ status: res.status, body: await json(res) });
      }
      expect(answers[0], label).toMatchObject({ status, body: { error: { code } } });
      expect(answers[0], label).toEqual(answers[1]);
    }
    expect([await service.listProjectGroups(user.id, theirBook), await service.getEntity(user.id, entity.id)])
      .toEqual(before);
  });

  it("PATCH sin campos y keys de extra mal formadas: 400 sin cambiar la ficha", async () => {
    const port = await json(await create({ name: "Muelle" }));
    for (const body of [
      { baseVersion: 1 }, { baseVersion: 1, extra: {} }, '{"baseVersion":1,"extra":{"__proto__":"x"}}',
    ]) {
      const res = await h.updateEntity(req("PATCH", "/x", body), ctx({ entityId: port.id }));
      expect(res.status).toBe(400);
      expect((await json(res)).error.code).toBe("invalid_input");
    }
    expect((await create(`{"groupId":"${groupId}","name":"x","extra":{"__proto__":"x"}}`)).status).toBe(400);
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: port.id })))).toMatchObject({ version: 1 });
  });

  it("otro usuario registrado recibe 404 en lo ajeno, en cada ruta y sin ningún dato en el cuerpo", async () => {
    const ana = await json(await create({ name: "Secreta" }));
    const type = await json(await h.createType(req("POST", "/x", { name: "Ajeno" }), ctx({ groupId })));
    const other = await register("intrusa");
    const get = () => req("GET", "/x", undefined, other);
    const post = (body: unknown, method = "POST") => req(method, "/x", body, other);
    const body = { name: "x", groupId };
    const responses = [
      ["Ficha", await h.getEntity(get(), ctx({ entityId: ana.id }))],
      ["Ficha", await h.updateEntity(post({ baseVersion: 1, name: "Robada" }, "PATCH"), ctx({ entityId: ana.id }))],
      ["Ficha", await h.deleteEntity(post(undefined, "DELETE"), ctx({ entityId: ana.id }))],
      ["Libro", await h.listProjectEntities(get(), ctx({ projectId }))],
      ["Libro", await h.createProjectEntity(post(body), ctx({ projectId }))],
      ["Libro", await h.listProjectGroups(get(), ctx({ projectId }))],
      ["Libro", await h.createProjectGroup(post({ name: "x" }), ctx({ projectId }))],
      ["Libro", await h.copyProjectGroups(post({ fromProjectId: projectId }), ctx({ projectId }))],
      ["Saga", await h.listSeriesEntities(get(), ctx({ seriesId }))],
      ["Saga", await h.createSeriesEntity(post(body), ctx({ seriesId }))],
      ["Saga", await h.listSeriesGroups(get(), ctx({ seriesId }))],
      ["Saga", await h.createSeriesGroup(post({ name: "x" }), ctx({ seriesId }))],
      ["Grupo", await h.getGroup(get(), ctx({ groupId }))],
      ["Grupo", await h.getGroupUsage(get(), ctx({ groupId }))],
      ["Grupo", await h.updateGroup(post({ baseVersion: 1, name: "x" }, "PATCH"), ctx({ groupId }))],
      ["Grupo", await h.deleteGroup(post(undefined, "DELETE"), ctx({ groupId }))],
      ["Grupo", await h.moveGroup(post({ afterId: groupId }), ctx({ groupId }))],
      ["Grupo", await h.createType(post({ name: "x" }), ctx({ groupId }))],
      ["Tipo", await h.updateType(post({ baseVersion: 1, name: "x" }, "PATCH"), ctx({ typeId: type.id }))],
      ["Tipo", await h.moveType(post({ afterId: type.id }), ctx({ typeId: type.id }))],
      ["Tipo", await h.deleteType(post(undefined, "DELETE"), ctx({ typeId: type.id }))],
    ] as const;
    for (const [what, res] of responses) {
      expect(res.status).toBe(404);
      // Solo código y mensaje genérico: ni details (versión actual) ni datos de lo ajeno.
      const found = what === "Ficha" || what === "Saga" ? "encontrada" : "encontrado";
      expect(await json(res)).toEqual({ error: { code: "not_found", message: `${what} no ${found}.` } });
    }
    expect(await json(await h.getEntity(req("GET", "/x"), ctx({ entityId: ana.id })))).toEqual(ana);
  });

  it("GET /entities/[id]/scenes: escenas agrupadas por libro, 404 y 401", async () => {
    const ana = await json(await create({ name: "Ana de las Escenas" }));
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
      entity: {
        id: ana.id, group_id: groupId, type_id: null, name: "Ana de las Escenas", project_id: projectId, series_id: null,
      },
      books: [{
        id: projectId, title: "Novela", withoutScenes: false,
        scenes: [{
          id: scene.id, title: "Escena", synopsis: "", chapter: { id: chapter.id, title: "Capítulo", number: 1, numbering: null },
          foundBy: ["mention"],
        }],
      }],
    });

    const none = await json(await create({ name: "Sin escenas" }));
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
    const port = await json(await create({ name: "Torre" }));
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
    const res = await create({ name: "x".repeat(70 * 1024) });
    expect(res.status).toBe(413);
  });
});
