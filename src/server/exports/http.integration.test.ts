// Rutas de la exportación de punta a punta, con sesión real y el rol de la app.
import { randomBytes, randomUUID } from "node:crypto";
import { NextRequest, type NextResponse } from "next/server";
import postgres from "postgres";
import { getDocumentProxy, extractText } from "unpdf";
import { afterAll, beforeAll, beforeEach, describe, expect, inject, it, vi } from "vitest";
import { createSessionGuard } from "../auth/http";
import { parseKeyring } from "../auth/secret-box";
import { createAuthService } from "../auth/service";
import { createManuscriptService } from "../manuscript/service";
import { runMaintenance } from "../maintenance/service";
import { doc, p } from "./fixtures";
import { createExportHandlers } from "./http";
import { createExportProcessor } from "./processor";
import { createExportService } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const auth = createAuthService({
  sql, keyring: parseKeyring(`v1:${randomBytes(32).toString("base64")}`, "v1"), backupPepper: randomBytes(32),
  limits: { registerIp: { max: 10_000, windowSeconds: 3600 } },
});
const manuscript = createManuscriptService({ sql });
const tasks: (() => Promise<unknown>)[] = [];
const SECRET = "s".repeat(43);
const build = (deps: { limit?: { max: number; windowSeconds: number }; secret?: string | null } = {}) =>
  createExportHandlers({
    service: createExportService({ sql, limit: deps.limit }),
    processor: createExportProcessor({ sql }),
    requireSession: createSessionGuard(auth, { secureCookies: false }),
    schedule: (task) => tasks.push(task),
    cronSecret: () => (deps.secret === undefined ? SECRET : deps.secret),
  });
const h = build();
const runScheduled = async () => {
  for (const task of tasks.splice(0)) await task();
};

const ORIGIN = "http://localhost:3000";
type Who = { cookie: string; userId: string; projectId: string };

async function account(title = "La canción del ñandú"): Promise<Who> {
  const { session, user } = await auth.register({
    email: `http-export-${randomUUID()}@example.com`, name: "Autora", password: "contraseña segura", ip: "local",
  });
  const { id: projectId } = await manuscript.createProject(user.id, title);
  const chapter = await manuscript.createChapter(user.id, projectId, "Uno");
  const scene = await manuscript.createScene(user.id, chapter.id, "");
  await manuscript.saveContent(user.id, scene.id, { content: doc(p("Había una vez")), baseVersion: 1 });
  return { cookie: `sw_session=${session.token}`, userId: user.id, projectId };
}

let alice: Who;
let bob: Who;
beforeAll(async () => {
  [alice, bob] = [await account(), await account()];
});
beforeEach(async () => {
  tasks.length = 0;
  await owner`DELETE FROM sunwriter.export_jobs`;
});

function req(method: string, path: string, opts: { cookie?: string; body?: unknown; origin?: string | null; auth?: string } = {}) {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.auth) headers.authorization = opts.auth;
  return new NextRequest(`${ORIGIN}${path}`, {
    method, headers,
    body: opts.body === undefined ? undefined : typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body),
  });
}
const ctx = <K extends string>(params: Record<K, string>) => ({ params: Promise.resolve(params) });

const BODY = { format: "pdf", locale: "es" };
const create = (who: Who, body: unknown = BODY, projectId = who.projectId, handlers = h) =>
  handlers.create(req("POST", "/x", { cookie: who.cookie, body }), ctx({ projectId }));
const get = (who: Who, exportId: string) => h.get(req("GET", "/x", { cookie: who.cookie }), ctx({ exportId }));
const download = (who: Who, exportId: string) => h.download(req("GET", "/x", { cookie: who.cookie }), ctx({ exportId }));
const list = (who: Who, projectId = who.projectId) =>
  h.list(req("GET", "/x", { cookie: who.cookie }), ctx({ projectId }));

async function expectError(res: NextResponse, status: number, code: string) {
  expect(res.status).toBe(status);
  expect((await res.json()).error.code).toBe(code);
}

describe("API de exportación", () => {
  it("de punta a punta: 202, se procesa después de responder, se consulta y se descarga", async () => {
    const res = await create(alice);
    expect(res.status).toBe(202);
    const job = await res.json();
    expect(job).toMatchObject({ status: "pending", format: "pdf", includeAuthor: false, downloadable: false });
    await expectError(await download(alice, job.id), 409, "export_not_ready");
    expect(tasks).toHaveLength(1);
    await runScheduled();

    const done = await get(alice, job.id);
    expect(done.headers.get("cache-control")).toBe("no-store");
    expect(await done.json()).toMatchObject({
      status: "done", downloadable: true, error: null, finishedAt: expect.any(String), expiresAt: expect.any(String),
    });
    expect((await (await list(alice)).json()).exports).toMatchObject([{ id: job.id, status: "done" }]);

    const file = await download(alice, job.id);
    expect(file.status).toBe(200);
    expect(file.headers.get("content-type")).toBe("application/pdf");
    expect(file.headers.get("cache-control")).toBe("no-store");
    expect(file.headers.get("x-content-type-options")).toBe("nosniff");
    expect(file.headers.get("content-disposition")).toBe(
      "attachment; filename=\"La cancion del nandu.pdf\"; filename*=UTF-8''La%20canci%C3%B3n%20del%20%C3%B1and%C3%BA.pdf",
    );
    const bytes = new Uint8Array(await file.arrayBuffer());
    expect(Number(file.headers.get("content-length"))).toBe(bytes.length);
    const { text } = await extractText(await getDocumentProxy(bytes), { mergePages: true });
    expect(text).toContain("Había una vez");
  });

  it("DOCX: tipo y nombre correctos", async () => {
    const job = await (await create(alice, { format: "docx", locale: "en", includeAuthor: true })).json();
    await runScheduled();
    const file = await download(alice, job.id);
    expect(file.headers.get("content-type")).toBe(
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    );
    expect(file.headers.get("content-disposition")).toContain('filename="La cancion del nandu.docx"');
    expect(Buffer.from(await file.arrayBuffer()).subarray(0, 2).toString()).toBe("PK");
  });

  it("lo ajeno responde 404 en todas las rutas y no se procesa nada en su nombre", async () => {
    const job = await (await create(alice)).json();
    await runScheduled();
    await expectError(await create(bob, BODY, alice.projectId), 404, "not_found");
    await expectError(await list(bob, alice.projectId), 404, "not_found");
    await expectError(await get(bob, job.id), 404, "not_found");
    await expectError(await download(bob, job.id), 404, "not_found");
    expect(tasks).toHaveLength(0);
    expect((await (await list(bob)).json()).exports).toEqual([]);
    for (const id of ["no-es-uuid", randomUUID()]) {
      await expectError(await get(alice, id), 404, "not_found");
      await expectError(await download(alice, id), 404, "not_found");
      await expectError(await create(alice, BODY, id), 404, "not_found");
    }
  });

  it("sin sesión 401; otro origen 403; cuerpo inválido 400", async () => {
    await expectError(await h.create(req("POST", "/x", { body: BODY }), ctx({ projectId: alice.projectId })), 401, "unauthenticated");
    await expectError(await h.list(req("GET", "/x"), ctx({ projectId: alice.projectId })), 401, "unauthenticated");
    await expectError(await h.download(req("GET", "/x"), ctx({ exportId: randomUUID() })), 401, "unauthenticated");
    for (const origin of ["https://otro.example", null]) {
      const res = await h.create(req("POST", "/x", { cookie: alice.cookie, body: BODY, origin }), ctx({ projectId: alice.projectId }));
      await expectError(res, 403, "forbidden_origin");
    }
    for (const body of [{}, { format: "epub", locale: "es" }, { format: "pdf" }, { format: "pdf", locale: "fr" },
      { ...BODY, includeAuthor: "sí" }, "no es json"]) {
      await expectError(await create(alice, body), 400, "invalid_input");
    }
    expect(tasks).toHaveLength(0);
  });

  it("vencido: 410 hasta que pasa el mantenimiento y 404 después", async () => {
    const job = await (await create(alice)).json();
    await runScheduled();
    await owner`UPDATE sunwriter.export_jobs SET expires_at = now() - interval '1 second' WHERE id = ${job.id}`;
    await expectError(await download(alice, job.id), 410, "export_expired");
    expect(await (await get(alice, job.id)).json()).toMatchObject({ status: "done", downloadable: false });
    expect((await runMaintenance({ sql })).deleted.exports).toBe(1);
    await expectError(await download(alice, job.id), 404, "not_found");
    await expectError(await get(alice, job.id), 404, "not_found");
  });

  it("fallido: 409 export_failed", async () => {
    const job = await (await create(alice)).json();
    await owner`UPDATE sunwriter.export_jobs SET status = 'failed', error_code = 'file_too_large',
                finished_at = now(), expires_at = now() + interval '1 day' WHERE id = ${job.id}`;
    await expectError(await download(alice, job.id), 409, "export_failed");
    expect(await (await get(alice, job.id)).json()).toMatchObject({ error: { code: "file_too_large" } });
  });

  it("pasado el límite: 429 con Retry-After", async () => {
    const who = await account();
    const limited = build({ limit: { max: 1, windowSeconds: 86_400 } });
    expect((await create(who, BODY, who.projectId, limited)).status).toBe(202);
    const res = await create(who, { format: "docx", locale: "es" }, who.projectId, limited);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    await expectError(res, 429, "rate_limited");
  });

  it("una cuenta de demo también exporta, y sus archivos se van con ella", async () => {
    const user = await auth.createDemoAccount("local");
    const session = await auth.issueDemoSession(user.id, user.demoExpiresAt);
    const { id: projectId } = await manuscript.createProject(user.id, "Demo");
    const demo = { cookie: `sw_session=${session.token}`, userId: user.id, projectId };
    const job = await (await create(demo)).json();
    await runScheduled();
    expect((await download(demo, job.id)).status).toBe(200);
    await auth.deleteAccount(user.id);
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.export_jobs WHERE id = ${job.id}`;
    expect(n).toBe(0);
  });
});

describe("GET /api/jobs/process", () => {
  const call = (handlers: typeof h, authorization?: string) =>
    handlers.process(req("GET", "/api/jobs/process", { origin: null, auth: authorization }));

  it("sin un secreto válido: el mismo 401 y no procesa", async () => {
    const job = await (await create(alice)).json();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const responses = [
      await call(h),
      await call(h, `Bearer ${"x".repeat(43)}`),
      await call(h, `Basic ${SECRET}`),
      await call(h, SECRET),
      await call(build({ secret: null }), `Bearer ${SECRET}`),
      await call(build({ secret: null }), "Bearer null"),
    ];
    log.mockRestore();
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "unauthenticated", message: "No autorizado." } });
    }
    expect(await (await get(alice, job.id)).json()).toMatchObject({ status: "pending" });
  });

  it("con el secreto procesa lo pendiente de todas las cuentas", async () => {
    const jobs = [await (await create(alice)).json(), await (await create(bob)).json()];
    const res = await call(h, `Bearer ${SECRET}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ done: 2, retry: 0, failed: 0, skipped: 0, errors: 0 });
    expect(await (await get(alice, jobs[0].id)).json()).toMatchObject({ status: "done" });
    expect(await (await get(bob, jobs[1].id)).json()).toMatchObject({ status: "done" });
  });
});
