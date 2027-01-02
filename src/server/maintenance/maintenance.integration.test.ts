// Mantenimiento periódico (ADR 0009), contra un Postgres real y con el rol de la app.
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import postgres, { type Sql } from "postgres";
import { afterAll, describe, expect, inject, it, vi } from "vitest";
import { createEntityService } from "../entities/service";
import { seedDemo } from "../demo/seed";
import { createManuscriptService, TRASH_RETENTION_DAYS } from "../manuscript/service";
import { createOutlineService } from "../outline/service";
import { createMaintenanceHandlers } from "./http";
import { runMaintenance } from "./service";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const manuscript = createManuscriptService({ sql });
const entities = createEntityService({ sql });
const outline = createOutlineService({ sql });

/** Todas las tablas con filas de una cuenta y la columna que la identifica. */
const OWNED_TABLES = async () => (await owner<{ table_name: string; column_name: string }[]>`
  SELECT c.table_name, c.column_name FROM information_schema.columns c
  JOIN information_schema.tables t USING (table_schema, table_name)
  WHERE c.table_schema = 'sunwriter' AND t.table_type = 'BASE TABLE' AND c.column_name IN ('owner_id', 'user_id')`);

async function rowsOf(userId: string) {
  const counts: Record<string, number> = {};
  for (const { table_name, column_name } of await OWNED_TABLES()) {
    const [{ n }] = await owner<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sunwriter.${owner(table_name)} WHERE ${owner(column_name)} = ${userId}`;
    counts[table_name] = n;
  }
  return counts;
}

async function createUser(demoExpiresIn: string | null = null): Promise<string> {
  const [u] = await owner<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash, demo_expires_at)
    VALUES (${`mant-${randomUUID()}@example.com`}, 'Autora', '!', now() + ${demoExpiresIn}::interval) RETURNING id`;
  return u.id;
}

const addSession = (userId: string, expiresIn: string) => owner`
  INSERT INTO sunwriter.sessions (user_id, token_hash, stage, expires_at)
  VALUES (${userId}, ${randomUUID()}, 'full', now() + ${expiresIn}::interval)`;

/** Cuenta con algo en cada tabla: la siembra de la demo, saga, versiones, grupos, papelera y sesión. */
async function fullAccount(demoExpiresIn: string | null): Promise<string> {
  const userId = await createUser(demoExpiresIn);
  await seedDemo({ manuscript, entities }, userId, "es");
  const [project] = await manuscript.listProjects(userId);
  await owner`INSERT INTO sunwriter.series (owner_id, name) VALUES (${userId}, 'Saga')`;
  // Un campo que se crea y se quita deja su nombre anotado (entity_retired_fields).
  const group = await entities.createProjectGroup(userId, project.id, "Barcos");
  await entities.updateGroup(userId, group.id, { baseVersion: 1, fields: [{ label: "Oficio", type: "text" }] });
  await entities.updateGroup(userId, group.id, { baseVersion: 2, fields: [] });
  await owner`INSERT INTO sunwriter.user_preferences (owner_id) VALUES (${userId})`;
  const { chapters } = await manuscript.getOutline(userId, project.id);
  await manuscript.createManualVersion(userId, chapters[0].scenes[0].id);
  await manuscript.deleteScene(userId, chapters[0].scenes[1].id);
  await manuscript.deleteChapter(userId, chapters[2].id);
  // Una ficha planeada en un capítulo vivo (chapter_entities).
  const { chapters: [planned], entities: [card] } = await outline.getOutline(userId, project.id);
  await outline.updateChapter(userId, planned.id, { baseVersion: planned.version, entityIds: [card.id] });
  await owner`INSERT INTO sunwriter.mfa_configs (user_id, totp_secret_sealed, status) VALUES (${userId}, 'x', 'PENDING_VERIFICATION')`;
  await owner`INSERT INTO sunwriter.backup_codes (user_id, code_hash) VALUES (${userId}, 'x')`;
  await addSession(userId, "1 hour");
  await addExport(userId, project.id, "1 hour");
  return userId;
}

/** Una exportación terminada; con `expiresIn` negativo, ya vencida. */
const addExport = (userId: string, projectId: string, expiresIn: string) => owner`
  INSERT INTO sunwriter.export_jobs (owner_id, project_id, format, locale, status, file, finished_at, expires_at)
  VALUES (${userId}, ${projectId}, 'pdf', 'es', 'done', ${Buffer.from("x")}, now(), now() + ${expiresIn}::interval)`;

/** Hace que la papelera de una cuenta lleve `days` días. */
async function ageTrash(userId: string, days: number) {
  await owner`UPDATE sunwriter.scenes SET deleted_at = deleted_at - make_interval(days => ${days})
              WHERE owner_id = ${userId} AND deleted_at IS NOT NULL`;
  await owner`UPDATE sunwriter.chapters SET deleted_at = deleted_at - make_interval(days => ${days})
              WHERE owner_id = ${userId} AND deleted_at IS NOT NULL`;
}

/** Sembrar tres cuentas completas se acerca a los 5 s por defecto en una máquina cargada. */
const SEEDS_TIMEOUT = 20_000;

describe("runMaintenance", () => {
  it("borra una demo vencida con todo lo suyo y no toca lo vigente ni las cuentas normales", async () => {
    await runMaintenance({ sql }); // parte de una base sin nada vencido
    const expired = await fullAccount("1 hour");
    const before = await rowsOf(expired);
    // La prueba solo vale si había filas en todas las tablas de la cuenta.
    for (const [table, n] of Object.entries(before)) expect(n, table).toBeGreaterThan(0);
    const alive = await fullAccount("1 hour");
    const real = await fullAccount(null);
    const [aliveRows, realRows] = [await rowsOf(alive), await rowsOf(real)];
    await owner`UPDATE sunwriter.users SET demo_expires_at = now() - interval '1 second' WHERE id = ${expired}`;

    const report = await runMaintenance({ sql });
    expect(report).toMatchObject({ ok: true, failed: [], deleted: { demoUsers: 1, trash: 0 } });
    for (const [table, n] of Object.entries(await rowsOf(expired))) expect(n, table).toBe(0);
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.users WHERE id = ${expired}`;
    expect(n).toBe(0);
    expect(await rowsOf(alive)).toEqual(aliveRows);
    expect(await rowsOf(real)).toEqual(realRows);
  }, SEEDS_TIMEOUT);

  it("borra sesiones, ventanas y exportaciones vencidas y la papelera vencida de varias cuentas; repetirlo da cero", async () => {
    await runMaintenance({ sql });
    const users = [await fullAccount(null), await fullAccount(null)];
    const recent = await fullAccount(null);
    const recentRows = await rowsOf(recent);
    for (const id of users) {
      await ageTrash(id, TRASH_RETENTION_DAYS + 1);
      await addSession(id, "-1 second");
      const [book] = await manuscript.listProjects(id);
      await addExport(id, book.id, "-1 second");
    }
    await owner`INSERT INTO sunwriter.rate_limits (key, window_start)
                VALUES (${randomUUID()}, now() - interval '2 days'), (${randomUUID()}, now())`;

    const report = await runMaintenance({ sql });
    // Por cuenta: una escena suelta y un capítulo (sus escenas caen en cascada o se cuentan como escenas).
    expect(report).toMatchObject({ ok: true, deleted: { demoUsers: 0, sessions: 2, rateLimitWindows: 1, exports: 2 } });
    expect(report.deleted.trash).toBeGreaterThanOrEqual(4);
    for (const id of users) {
      const [{ n }] = await owner<{ n: number }[]>`
        SELECT (SELECT count(*) FROM sunwriter.scenes WHERE owner_id = ${id} AND deleted_at IS NOT NULL)::int
             + (SELECT count(*) FROM sunwriter.chapters WHERE owner_id = ${id} AND deleted_at IS NOT NULL)::int AS n`;
      expect(n).toBe(0);
      expect((await rowsOf(id)).sessions).toBe(1);
      expect((await rowsOf(id)).export_jobs).toBe(1); // la vigente
    }
    expect(await rowsOf(recent)).toEqual(recentRows);

    expect((await runMaintenance({ sql })).deleted).toEqual({ demoUsers: 0, sessions: 0, rateLimitWindows: 0, exports: 0, trash: 0 });
  }, SEEDS_TIMEOUT);

  it("si una parte falla, las demás siguen y el informe la nombra", async () => {
    const id = await createUser("-1 second");
    const real = await createUser();
    await addSession(real, "-1 second");
    // Falla solo la sentencia que borra sesiones.
    const flaky = new Proxy(sql, {
      apply(target, self, args: [TemplateStringsArray, ...unknown[]]) {
        if (String(args[0]).includes("DELETE FROM sunwriter.sessions")) return Promise.reject(new Error("fallo provocado"));
        return Reflect.apply(target as unknown as (...a: unknown[]) => unknown, self, args);
      },
    }) as Sql;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const report = await runMaintenance({ sql: flaky });
    log.mockRestore();
    expect(report).toMatchObject({ ok: false, failed: ["sessions"], deleted: { sessions: 0 } });
    expect(report.deleted.demoUsers).toBeGreaterThanOrEqual(1);
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.users WHERE id = ${id}`;
    expect(n).toBe(0);
    expect((await rowsOf(real)).sessions).toBe(1);
  });

  it("si falla la papelera de una cuenta, se limpian las de las demás y el informe lo dice", async () => {
    await runMaintenance({ sql });
    const users = [await createUser(), await createUser()];
    for (const id of users) {
      const { id: projectId } = await manuscript.createProject(id, "Novela");
      const chapter = await manuscript.createChapter(id, projectId, "I");
      await manuscript.deleteScene(id, (await manuscript.createScene(id, chapter.id, "a")).id);
      await ageTrash(id, TRASH_RETENTION_DAYS + 1);
    }
    // Falla solo la primera transacción: la de la primera cuenta que se recorra.
    let pending = true;
    const flaky = new Proxy(sql, {
      get(target, prop) {
        if (prop !== "begin" || !pending) return Reflect.get(target, prop);
        return () => {
          pending = false;
          return Promise.reject(new Error("fallo provocado"));
        };
      },
    });
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const report = await runMaintenance({ sql: flaky });
    log.mockRestore();

    expect(report).toMatchObject({ ok: false, failed: ["trash"] });
    const [{ n }] = await owner<{ n: number }[]>`
      SELECT count(*)::int AS n FROM sunwriter.scenes WHERE owner_id IN ${owner(users)}`;
    // La cuenta que falló pudo ser una de estas dos (o cualquier otra): como mucho queda una sin limpiar.
    expect(n).toBeLessThanOrEqual(1);
    expect(report.deleted.trash).toBeGreaterThanOrEqual(1);
  });
});

describe("GET /api/cron/maintenance", () => {
  const secret = "s".repeat(43);
  const call = (handlers: ReturnType<typeof createMaintenanceHandlers>, authorization?: string) =>
    handlers.run(new NextRequest("http://localhost:3000/api/cron/maintenance", {
      headers: authorization ? { authorization } : {},
    }));
  const build = (value: string | null) =>
    createMaintenanceHandlers({ secret: () => value, run: () => runMaintenance({ sql }) });

  it("sin cabecera, con secreto incorrecto, otro esquema o sin configurar: el mismo 401 y no borra nada", async () => {
    const id = await createUser("-1 second");
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const responses = [
      await call(build(secret)),
      await call(build(secret), `Bearer ${"x".repeat(43)}`),
      await call(build(secret), `Basic ${secret}`),
      await call(build(secret), secret),
      await call(build(null), `Bearer ${secret}`),
      await call(build(null), "Bearer null"),
    ];
    log.mockRestore();
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: { code: "unauthenticated", message: "No autorizado." } });
    }
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.users WHERE id = ${id}`;
    expect(n).toBe(1);
  });

  it("con el secreto correcto: 200 y los conteos; 500 con el informe si algo falló", async () => {
    const res = await call(build(secret), `Bearer ${secret}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ ok: true, failed: [], deleted: { demoUsers: expect.any(Number) } });

    const report = { ok: false, failed: ["trash" as const], deleted: { demoUsers: 0, sessions: 0, rateLimitWindows: 0, exports: 0, trash: 0 } };
    const failing = createMaintenanceHandlers({ secret: () => secret, run: async () => report });
    const bad = await call(failing, `Bearer ${secret}`);
    expect(bad.status).toBe(500);
    expect(await bad.json()).toEqual(report);
  });
});
