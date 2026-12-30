import { randomBytes } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { createManuscriptService } from "../manuscript/service";
import { createSeriesHandlers } from "./http";
import { createSeriesService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const h = createSeriesHandlers(createSeriesService({ sql }), createSessionGuard(auth, { secureCookies: false }));
const books = createManuscriptService({ sql });

const ORIGIN = "http://localhost:3000";
const MISSING = "00000000-0000-4000-8000-000000000000";

async function register(who: string) {
  const { user, session } = await auth.register({
    email: `http-sagas-${who}-${Date.now()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  return { cookie: `sw_session=${session.token}`, userId: user.id };
}

let alice: { cookie: string; userId: string };
let bob: { cookie: string; userId: string };
beforeAll(async () => {
  [alice, bob] = await Promise.all([register("alice"), register("bob")]);
});

function req(method: string, body?: unknown, opts: { cookie?: string | null; origin?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json", origin: opts.origin ?? ORIGIN };
  const c = opts.cookie === undefined ? alice.cookie : opts.cookie;
  if (c) headers.cookie = c;
  return new NextRequest(`${ORIGIN}/api/series`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
}
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });
const json = async (res: NextResponse) => res.json();
const errorCode = async (res: NextResponse) => (await json(res)).error.code;

const newSeries = async (name = "Saga") => json(await h.createSeries(req("POST", { name })));
const newBook = (title: string) => books.createProject(alice.userId, title);
const add = (seriesId: string, projectId: string, opts?: { cookie: string }) =>
  h.addProject(req("POST", { projectId }, opts), ctx({ seriesId }));

describe("API de sagas", () => {
  it("sin sesión: 401", async () => {
    const res = await h.listSeries(req("GET", undefined, { cookie: null }));
    expect(res.status).toBe(401);
  });

  it("las escrituras exigen el mismo origen (CSRF)", async () => {
    const opts = { origin: "https://otro-sitio.example" };
    const ids = ctx({ seriesId: MISSING, projectId: MISSING });
    for (const res of [
      await h.createSeries(req("POST", { name: "x" }, opts)),
      await h.renameSeries(req("PATCH", { name: "x" }, opts), ids),
      await h.deleteSeries(req("DELETE", undefined, opts), ids),
      await h.addProject(req("POST", { projectId: MISSING }, opts), ids),
      await h.removeProject(req("DELETE", undefined, opts), ids),
      await h.moveProject(req("POST", {}, opts), ids),
    ]) expect(res.status).toBe(403);
  });

  it("flujo completo, con sus códigos de estado", async () => {
    const created = await h.createSeries(req("POST", { name: "  Mi saga  " }));
    expect(created.status).toBe(201);
    expect(created.headers.get("cache-control")).toBe("no-store");
    const series = await json(created);
    expect(series).toMatchObject({ name: "Mi saga", project_count: 0 });
    const sid = ctx({ seriesId: series.id });

    const listed = await h.listSeries(req("GET"));
    expect(listed.status).toBe(200);
    expect((await json(listed)).series.map((s: { id: string }) => s.id)).toContain(series.id);

    const renamed = await h.renameSeries(req("PATCH", { name: "Otro nombre" }), sid);
    expect(renamed.status).toBe(200);
    expect((await json(renamed)).name).toBe("Otro nombre");

    const a = await newBook("a");
    const b = await newBook("b");
    const added = await add(series.id, a.id);
    expect(added.status).toBe(201);
    expect(await json(added)).toMatchObject({ id: a.id, title: "a", series_id: series.id });
    await add(series.id, b.id);
    expect((await add(series.id, a.id)).status).toBe(200);

    const other = await newSeries();
    const conflict = await add(other.id, a.id);
    expect(conflict.status).toBe(409);
    expect(await errorCode(conflict)).toBe("already_in_series");

    const move = (body: unknown) => h.moveProject(req("POST", body), ctx({ seriesId: series.id, projectId: a.id }));
    const moved = await move({ afterId: b.id });
    expect(moved.status).toBe(200);
    expect(await json(moved)).toMatchObject({ id: a.id, seriesId: series.id, position: expect.any(String) });
    const invalid = await move({});
    expect(invalid.status).toBe(400);
    expect(await errorCode(invalid)).toBe("invalid_move");
    const c = await newBook("c");
    await add(series.id, c.id); // orden: b, a, c
    const stale = await move({ afterId: c.id, beforeId: b.id });
    expect(stale.status).toBe(409);
    expect(await errorCode(stale)).toBe("stale_move");
    const notAdjacent = await move({ afterId: b.id }); // b ya no es el último: c quedó después
    expect(notAdjacent.status).toBe(409);
    expect(await errorCode(notAdjacent)).toBe("stale_move");

    const view = await h.getSeries(req("GET"), sid);
    expect(view.status).toBe(200);
    expect(view.headers.get("cache-control")).toBe("no-store");
    const body = await json(view);
    expect(body.series).toMatchObject({ id: series.id, project_count: 3 });
    expect(body.projects.map((p: { title: string }) => p.title)).toEqual(["b", "a", "c"]);

    const removed = await h.removeProject(req("DELETE"), ctx({ seriesId: series.id, projectId: a.id }));
    expect(removed.status).toBe(204);
    expect((await h.deleteSeries(req("DELETE"), sid)).status).toBe(204);
    expect((await h.getSeries(req("GET"), sid)).status).toBe(404);
  });

  it("borrar una saga con fichas: 409 series_not_empty", async () => {
    const created = await json(await h.createSeries(req("POST", { name: "Con fichas" })));
    const sid = ctx({ seriesId: created.id });
    // El dueño de la saga crea en ella una ficha.
    await owner`
      INSERT INTO sunwriter.entities (owner_id, series_id, group_id, name)
      SELECT owner_id, series_id, id, 'Eva' FROM sunwriter.entity_groups WHERE series_id = ${created.id}`;
    const res = await h.deleteSeries(req("DELETE"), sid);
    expect(res.status).toBe(409);
    expect((await json(res)).error.code).toBe("series_not_empty");
    expect((await h.getSeries(req("GET"), sid)).status).toBe(200);
  });

  it("valida el nombre y el projectId", async () => {
    const series = await newSeries();
    for (const name of ["", "   ", "x".repeat(201)]) {
      const res = await h.createSeries(req("POST", { name }));
      expect(res.status).toBe(400);
      expect(await errorCode(res)).toBe("invalid_input");
      expect((await h.renameSeries(req("PATCH", { name }), ctx({ seriesId: series.id }))).status).toBe(400);
    }
    expect((await h.createSeries(req("POST", { name: "x".repeat(200) }))).status).toBe(201);
    const res = await add(series.id, "123");
    expect(res.status).toBe(400);
    expect(await errorCode(res)).toBe("invalid_input");
  });

  it("conserva tildes, eñes y emojis (UTF-8)", async () => {
    const name = "Sagá Ñandú — «años» 🌅";
    const series = await newSeries(name);
    expect(series.name).toBe(name);
    const view = await json(await h.getSeries(req("GET"), ctx({ seriesId: series.id })));
    expect(view.series.name).toBe(name);
  });

  it("un id de ruta que no es UUID da 404", async () => {
    const series = await newSeries();
    const bad = "123; DROP TABLE x";
    for (const res of [
      await h.getSeries(req("GET"), ctx({ seriesId: bad })),
      await h.renameSeries(req("PATCH", { name: "x" }), ctx({ seriesId: bad })),
      await h.deleteSeries(req("DELETE"), ctx({ seriesId: bad })),
      await add(bad, MISSING),
      await h.removeProject(req("DELETE"), ctx({ seriesId: series.id, projectId: bad })),
      await h.moveProject(req("POST", {}), ctx({ seriesId: series.id, projectId: bad })),
    ]) expect(res.status).toBe(404);
  });

  it("aislamiento: con la sesión de Bob, lo de Alice da 404", async () => {
    const series = await newSeries("De Alice");
    const a = await newBook("de Alice");
    const loose = await newBook("suelto de Alice");
    await add(series.id, a.id);
    const asBob = { cookie: bob.cookie };
    const bobSeries = await json(await h.createSeries(req("POST", { name: "De Bob" }, asBob)));
    const bobBook = await books.createProject(bob.userId, "de Bob");
    const sid = ctx({ seriesId: series.id });
    const both = ctx({ seriesId: series.id, projectId: a.id });

    for (const res of [
      await h.getSeries(req("GET", undefined, asBob), sid),
      await h.renameSeries(req("PATCH", { name: "robada" }, asBob), sid),
      await h.deleteSeries(req("DELETE", undefined, asBob), sid),
      await add(series.id, bobBook.id, asBob),
      await add(bobSeries.id, loose.id, asBob),
      await add(bobSeries.id, a.id, asBob),
      await h.removeProject(req("DELETE", undefined, asBob), both),
      await h.moveProject(req("POST", { beforeId: a.id }, asBob), both),
    ]) expect(res.status).toBe(404);

    const bobList = await json(await h.listSeries(req("GET", undefined, asBob)));
    expect(bobList.series.map((s: { id: string }) => s.id)).toEqual([bobSeries.id]);
    const view = await json(await h.getSeries(req("GET"), sid));
    expect(view.series).toMatchObject({ name: "De Alice", project_count: 1 });
  });
});
