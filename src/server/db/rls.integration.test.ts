// Pruebas de aislamiento entre escritores: el argumento central de seguridad de SunWriter.
// Se conectan como sunwriter_app (el mismo rol que usa la app) contra un Postgres real.
import postgres, { type TransactionSql } from "postgres";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";
import { withUser } from "./with-user";

const app = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([app.end(), owner.end()]));

const DOMAIN_TABLES = [
  "series", "projects", "chapters", "scenes", "scene_versions", "entities", "entity_groups", "entity_types",
  "entity_retired_fields", "scene_entities", "user_preferences", "export_jobs",
  "chapter_entities",
] as const;

const PERMISSION_DENIED = { code: "42501" };
const FK_VIOLATION = { code: "23503" };
const CHECK_VIOLATION = { code: "23514" };

let emailSeq = 0;
async function createUser(): Promise<string> {
  // Registro: lo hace el módulo de auth como sunwriter_app, sin withUser.
  const [u] = await app<{ id: string }[]>`
    INSERT INTO sunwriter.users (email, name, password_hash)
    VALUES (${`escritor${++emailSeq}-${Date.now()}@example.com`}, 'Escritor', 'scrypt$test') RETURNING id`;
  return u.id;
}

type Manuscript = {
  seriesId: string; projectId: string; chapterId: string; sceneId: string;
  characterId: string; sagaCharacterId: string; groupId: string; typeId: string; sagaGroupId: string;
};

/** Un grupo suelto, sin pasar por el servicio. */
async function insertGroup(tx: TransactionSql, scope: { project_id: string } | { series_id: string }) {
  const [g] = await tx<{ id: string }[]>`
    INSERT INTO sunwriter.entity_groups ${tx({ ...scope, builtin: "characters", position: "a0" })} RETURNING id`;
  return g.id;
}

/** Un manuscrito completo: saga, libro, capítulo, escena, grupo, tipo, fichas, enlace y versión. */
async function seedManuscript(userId: string): Promise<Manuscript> {
  return withUser(app, userId, async (tx) => {
    const [s] = await tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga') RETURNING id`;
    const [p] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.projects (title, series_id, series_position) VALUES ('Libro 1', ${s.id}, 'a0') RETURNING id`;
    const [c] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.chapters (project_id, title, position) VALUES (${p.id}, 'Capítulo 1', 'a0') RETURNING id`;
    const [sc] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.scenes (project_id, chapter_id, title, position, content_text)
      VALUES (${p.id}, ${c.id}, 'Escena 1', 'a0', 'Texto inédito') RETURNING id`;
    // El libro está en la saga: sus dos fichas son de la saga.
    const sagaGroupId = await insertGroup(tx, { series_id: s.id });
    const [t] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.entity_types (group_id, name, position) VALUES (${sagaGroupId}, 'Protagonista', 'a0') RETURNING id`;
    const [loose] = await tx<{ id: string }[]>`INSERT INTO sunwriter.projects (title) VALUES ('Suelto') RETURNING id`;
    const groupId = await insertGroup(tx, { project_id: loose.id });
    const [ch] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.entities (series_id, group_id, name) VALUES (${s.id}, ${sagaGroupId}, 'Ana') RETURNING id`;
    const [sagaCh] = await tx<{ id: string }[]>`
      INSERT INTO sunwriter.entities (series_id, group_id, type_id, name)
      VALUES (${s.id}, ${sagaGroupId}, ${t.id}, 'Bruno') RETURNING id`;
    await tx`INSERT INTO sunwriter.entity_retired_fields (key, label, type) VALUES ('f_aaaaaaaaaa', 'Apodo', 'text')`;
    await tx`INSERT INTO sunwriter.scene_entities (scene_id, entity_id) VALUES (${sc.id}, ${ch.id}), (${sc.id}, ${sagaCh.id})`;
    await tx`INSERT INTO sunwriter.scene_versions (scene_id, content, kind) VALUES (${sc.id}, '{"type":"doc"}', 'manual')`;
    await tx`INSERT INTO sunwriter.chapter_entities (chapter_id, entity_id) VALUES (${c.id}, ${ch.id})`;
    await tx`INSERT INTO sunwriter.user_preferences (preferences) VALUES ('{"mode": "dark"}')`;
    await tx`INSERT INTO sunwriter.export_jobs (project_id, format, locale) VALUES (${p.id}, 'pdf', 'es')`;
    return {
      seriesId: s.id, projectId: p.id, chapterId: c.id, sceneId: sc.id,
      characterId: ch.id, sagaCharacterId: sagaCh.id, groupId, typeId: t.id, sagaGroupId,
    };
  });
}

async function countAll(tx: TransactionSql): Promise<Record<string, number>> {
  const counts: Record<string, number> = {};
  for (const t of DOMAIN_TABLES) {
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ${tx("sunwriter." + t)}`;
    counts[t] = n;
  }
  return counts;
}

let alice: string;
let bob: string;
let a: Manuscript;
let b: Manuscript;

beforeAll(async () => {
  [alice, bob] = await Promise.all([createUser(), createUser()]);
  [a, b] = await Promise.all([seedManuscript(alice), seedManuscript(bob)]);
});

describe("separación de roles", () => {
  it("sin withUser, la conexión de la app no puede leer manuscritos (falla cerrado)", async () => {
    await expect(app`SELECT * FROM sunwriter.scenes`).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("dentro de withUser no se puede leer la tabla de usuarios ni la de sesiones", async () => {
    await expect(withUser(app, alice, (tx) => tx`SELECT * FROM sunwriter.users`)).rejects.toMatchObject(PERMISSION_DENIED);
    await expect(withUser(app, alice, (tx) => tx`SELECT * FROM sunwriter.sessions`)).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("como app_user pero sin user_id: no ve nada y no puede crear filas", async () => {
    const counts = await app.begin(async (tx) => {
      await tx`SET LOCAL ROLE app_user`;
      return countAll(tx);
    });
    expect(Object.values(counts).every((n) => n === 0)).toBe(true);
    await expect(
      app.begin(async (tx) => {
        await tx`SET LOCAL ROLE app_user`;
        await tx`INSERT INTO sunwriter.projects (title) VALUES ('sin dueño')`;
      }),
      // owner_id queda NULL y el WITH CHECK de la política (NULL = NULL) lo rechaza antes que el NOT NULL.
    ).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("la identidad no se filtra a la siguiente transacción en la misma conexión (pooler)", async () => {
    const single = postgres(inject("appDbUrl"), { max: 1, onnotice: () => {} });
    try {
      await withUser(single, alice, (tx) => tx`SELECT 1`);
      const [row] = await single<{ role: string; uid: string | null }[]>`
        SELECT current_user AS role, nullif(current_setting('app.user_id', true), '') AS uid`;
      expect(row).toEqual({ role: "sunwriter_app", uid: null });
    } finally {
      await single.end();
    }
  });
});

describe("aislamiento entre escritores (RLS)", () => {
  it("cada uno ve exactamente sus filas en todas las tablas del dominio", async () => {
    const expected = {
      series: 1, projects: 2, chapters: 1, scenes: 1, scene_versions: 1,
      entities: 2, entity_groups: 2, entity_types: 1, entity_retired_fields: 1, scene_entities: 2, user_preferences: 1, export_jobs: 1,
      chapter_entities: 1,
    };
    expect(await withUser(app, alice, countAll)).toEqual(expected);
    expect(await withUser(app, bob, countAll)).toEqual(expected);
  });

  it("Bob no puede leer la escena de Alice aunque conozca su id", async () => {
    const rows = await withUser(app, bob, (tx) => tx`SELECT * FROM sunwriter.scenes WHERE id = ${a.sceneId}`);
    expect(rows).toHaveLength(0);
  });

  it("Bob no puede modificar ni borrar filas de Alice (0 filas afectadas)", async () => {
    const updated = await withUser(app, bob, (tx) => tx`UPDATE sunwriter.scenes SET title = 'hackeado' WHERE id = ${a.sceneId}`);
    const deleted = await withUser(app, bob, (tx) => tx`DELETE FROM sunwriter.projects WHERE id = ${a.projectId}`);
    expect(updated.count).toBe(0);
    expect(deleted.count).toBe(0);
    const [scene] = await withUser(app, alice, (tx) => tx<{ title: string }[]>`SELECT title FROM sunwriter.scenes WHERE id = ${a.sceneId}`);
    expect(scene.title).toBe("Escena 1");
  });

  it("Bob no puede crear filas a nombre de Alice", async () => {
    await expect(
      withUser(app, bob, (tx) => tx`INSERT INTO sunwriter.projects (owner_id, title) VALUES (${alice}, 'regalo')`),
    ).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("Bob no puede traspasar su propia fila a Alice", async () => {
    await expect(
      withUser(app, bob, (tx) => tx`UPDATE sunwriter.projects SET owner_id = ${alice} WHERE id = ${b.projectId}`),
    ).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("FK compuesta: Bob no puede colgar un capítulo del proyecto de Alice", async () => {
    // Las comprobaciones de FK ignoran RLS: con una FK simple (project_id) esto funcionaría.
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.chapters (project_id, title, position) VALUES (${a.projectId}, 'intruso', 'z0')`),
    ).rejects.toMatchObject(FK_VIOLATION);
  });

  it("las vistas de lo vivo respetan la RLS: Bob no ve filas de Alice, vivas o borradas", async () => {
    // security_invoker: la vista se evalúa con el usuario que consulta (sin él, vería las filas de todos).
    const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
    const [aliceScenes, bobScenes] = await Promise.all([
      withUser(app, alice, (tx) => tx<{ id: string }[]>`SELECT id FROM sunwriter.live_scenes`),
      withUser(app, bob, (tx) => tx<{ id: string }[]>`SELECT id FROM sunwriter.live_scenes`),
    ]);
    expect(ids(aliceScenes)).toEqual([a.sceneId]);
    expect(ids(bobScenes)).toEqual([b.sceneId]);
    const bobChapters = await withUser(app, bob, (tx) => tx<{ id: string }[]>`SELECT id FROM sunwriter.live_chapters`);
    expect(ids(bobChapters)).toEqual([b.chapterId]);
    // Sin identidad, como app_user pero sin user_id: tampoco se ve nada a través de la vista.
    const none = await app.begin(async (tx) => {
      await tx`SET LOCAL ROLE app_user`;
      return tx`SELECT id FROM sunwriter.live_scenes`;
    });
    expect(none).toHaveLength(0);
    // Y una escritura a través de la vista tampoco alcanza lo ajeno.
    const updated = await withUser(app, bob, (tx) => tx`UPDATE sunwriter.live_scenes SET deleted_at = now() WHERE id = ${a.sceneId}`);
    expect(updated.count).toBe(0);
    // Ni los ajustes de capítulos, que entraron en la vista al recrearla (0012).
    const described = await withUser(app, bob, (tx) =>
      tx`UPDATE sunwriter.live_chapters SET description = 'intruso', numbered = false WHERE id = ${a.chapterId}`);
    expect(described.count).toBe(0);
  });

  it("la limpieza de un usuario no borra lo vencido de otro", async () => {
    // Con deleted_at envejecido desde el dueño (RLS no se aplica al superusuario de las pruebas).
    const carol = await createUser();
    const dave = await createUser();
    const [mc, md] = await Promise.all([seedManuscript(carol), seedManuscript(dave)]);
    await owner`UPDATE sunwriter.scenes SET deleted_at = now() - interval '8 days' WHERE id IN ${owner([mc.sceneId, md.sceneId])}`;
    const purged = await withUser(app, carol, (tx) => tx<{ n: number }[]>`
      SELECT sunwriter.purge_expired_trash(interval '7 days') AS n`);
    expect(purged[0].n).toBe(1);
    const left = await owner<{ id: string }[]>`SELECT id FROM sunwriter.scenes WHERE id IN ${owner([mc.sceneId, md.sceneId])}`;
    expect(left.map((r) => r.id)).toEqual([md.sceneId]);
  });

  it("preferencias: Bob no lee, modifica ni crea las de Alice", async () => {
    const aliceRead = await withUser(app, alice, (tx) => tx<{ preferences: { mode: string } }[]>`SELECT preferences FROM sunwriter.user_preferences`);
    expect(aliceRead).toEqual([{ preferences: { mode: "dark" } }]);
    const bobSees = await withUser(app, bob, (tx) => tx<{ owner_id: string }[]>`SELECT owner_id FROM sunwriter.user_preferences`);
    expect(bobSees.map((r) => r.owner_id)).toEqual([bob]);
    const updated = await withUser(app, bob, (tx) => tx`UPDATE sunwriter.user_preferences SET preferences = '{}' WHERE owner_id = ${alice}`);
    expect(updated.count).toBe(0);
    await expect(
      withUser(app, bob, (tx) => tx`INSERT INTO sunwriter.user_preferences (owner_id, preferences) VALUES (${alice}, '{}')`),
    ).rejects.toMatchObject(PERMISSION_DENIED);
    const aliceAfter = await withUser(app, alice, (tx) => tx<{ preferences: { mode: string } }[]>`SELECT preferences FROM sunwriter.user_preferences`);
    expect(aliceAfter[0].preferences.mode).toBe("dark");
  });

  it("preferencias: el valor debe ser un objeto JSON", async () => {
    const carol = await createUser();
    await expect(
      withUser(app, carol, (tx) => tx`INSERT INTO sunwriter.user_preferences (preferences) VALUES ('[]')`),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("Bob no lee ni toca los grupos, tipos y nombres anotados de Alice, ni cuelga nada de ellos", async () => {
    for (const table of ["entity_groups", "entity_types", "entity_retired_fields"]) {
      const seen = await withUser(app, bob, (tx) =>
        tx`SELECT * FROM ${tx("sunwriter." + table)} WHERE owner_id = ${alice}`);
      const changed = await withUser(app, bob, (tx) =>
        tx`UPDATE ${tx("sunwriter." + table)} SET owner_id = ${bob} WHERE owner_id = ${alice}`);
      const deleted = await withUser(app, bob, (tx) =>
        tx`DELETE FROM ${tx("sunwriter." + table)} WHERE owner_id = ${alice}`);
      expect([seen.length, changed.count, deleted.count], table).toEqual([0, 0, 0]);
    }
    // Las FK ignoran RLS: llevan owner_id para que no se pueda colgar nada de lo ajeno.
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.entity_groups (project_id, name, position) VALUES (${a.projectId}, 'Intruso', 'z0')`),
    ).rejects.toMatchObject(FK_VIOLATION);
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.entity_types (group_id, name, position) VALUES (${a.sagaGroupId}, 'Intruso', 'z0')`),
    ).rejects.toMatchObject(FK_VIOLATION);
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.entities (project_id, group_id, name) VALUES (${b.projectId}, ${a.groupId}, 'x')`),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("Bob no puede enlazar su escena con un personaje de Alice", async () => {
    // Lo detiene primero el trigger de alcance (BEFORE): corre bajo RLS y no ve la ficha de Alice.
    // La FK compuesta (que se comprueba después) queda como segunda barrera.
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.scene_entities (scene_id, entity_id) VALUES (${b.sceneId}, ${a.characterId})`),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });
});

describe("cola de exportación", () => {
  /** Un trabajo terminado, con archivo. `expiresIn` negativo: ya venció. */
  async function doneJob(expiresIn: string) {
    const userId = await createUser();
    const { projectId } = await seedManuscript(userId);
    const [{ id }] = await owner<{ id: string }[]>`
      UPDATE sunwriter.export_jobs SET status = 'done', file = ${Buffer.from("x")}, finished_at = now(),
             expires_at = now() + ${expiresIn}::interval
      WHERE project_id = ${projectId} RETURNING id`;
    return { userId, projectId, id };
  }
  const exists = async (id: string) => (await owner`SELECT 1 FROM sunwriter.export_jobs WHERE id = ${id}`).length === 1;

  it("Bob no lee, modifica, borra ni crea exportaciones de Alice", async () => {
    const [{ id }] = await owner<{ id: string }[]>`SELECT id FROM sunwriter.export_jobs WHERE project_id = ${a.projectId}`;
    expect(await withUser(app, bob, (tx) => tx`SELECT * FROM sunwriter.export_jobs WHERE id = ${id}`)).toHaveLength(0);
    const updated = await withUser(app, bob, (tx) => tx`UPDATE sunwriter.export_jobs SET attempts = 9 WHERE id = ${id}`);
    const deleted = await withUser(app, bob, (tx) => tx`DELETE FROM sunwriter.export_jobs WHERE id = ${id}`);
    expect([updated.count, deleted.count]).toEqual([0, 0]);
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.export_jobs (project_id, format, locale) VALUES (${a.projectId}, 'docx', 'es')`),
    ).rejects.toMatchObject(FK_VIOLATION);
    await expect(
      withUser(app, bob, (tx) => tx`
        INSERT INTO sunwriter.export_jobs (owner_id, project_id, format, locale)
        VALUES (${alice}, ${a.projectId}, 'docx', 'es')`),
    ).rejects.toMatchObject(PERMISSION_DENIED);
  });

  it("sunwriter_app ve las columnas de la cola de todas las cuentas, pero no el archivo ni el libro", async () => {
    const rows = await app`
      SELECT id, owner_id, status, attempts, created_at, started_at, finished_at, expires_at FROM sunwriter.export_jobs`;
    expect(rows.map((r) => r.owner_id)).toEqual(expect.arrayContaining([alice, bob]));
    for (const query of [
      app`SELECT file FROM sunwriter.export_jobs`,
      app`SELECT project_id FROM sunwriter.export_jobs`,
      app`SELECT * FROM sunwriter.export_jobs`,
      app`UPDATE sunwriter.export_jobs SET status = 'failed'`,
      app`INSERT INTO sunwriter.export_jobs (owner_id, project_id, format, locale)
          VALUES (${alice}, ${a.projectId}, 'docx', 'es')`,
    ]) {
      await expect(query).rejects.toMatchObject(PERMISSION_DENIED);
    }
  });

  it("sunwriter_app solo puede borrar lo vencido", async () => {
    const expired = await doneJob("-1 second");
    const alive = await doneJob("1 hour");
    await app`DELETE FROM sunwriter.export_jobs`; // sin WHERE: la política decide
    expect(await exists(expired.id)).toBe(false);
    expect(await exists(alive.id)).toBe(true);
    const [{ n }] = await owner<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.export_jobs WHERE status = 'pending'`;
    expect(n).toBeGreaterThanOrEqual(2); // las de Alice y Bob siguen
  });

  it("los estados deben ser coherentes y no hay dos iguales en curso", async () => {
    const [{ id }] = await owner<{ id: string }[]>`SELECT id FROM sunwriter.export_jobs WHERE project_id = ${a.projectId}`;
    for (const bad of [
      owner`UPDATE sunwriter.export_jobs SET status = 'done' WHERE id = ${id}`,
      owner`UPDATE sunwriter.export_jobs SET file = ${Buffer.from("x")} WHERE id = ${id}`,
      owner`UPDATE sunwriter.export_jobs SET error_code = 'x' WHERE id = ${id}`,
      owner`UPDATE sunwriter.export_jobs SET expires_at = now() WHERE id = ${id}`,
      owner`UPDATE sunwriter.export_jobs SET status = 'processing' WHERE id = ${id}`,
    ]) {
      await expect(bad).rejects.toMatchObject(CHECK_VIOLATION);
    }
    await expect(
      withUser(app, alice, (tx) => tx`
        INSERT INTO sunwriter.export_jobs (project_id, format, locale) VALUES (${a.projectId}, 'pdf', 'es')`),
    ).rejects.toMatchObject({ code: "23505" });
  });

  it("borrar el libro o la cuenta se lleva sus exportaciones", async () => {
    const one = await doneJob("1 hour");
    await withUser(app, one.userId, (tx) => tx`DELETE FROM sunwriter.projects WHERE id = ${one.projectId}`);
    const two = await doneJob("1 hour");
    await app`DELETE FROM sunwriter.users WHERE id = ${two.userId}`;
    expect([await exists(one.id), await exists(two.id)]).toEqual([false, false]);
  });
});

describe("integridad del dominio", () => {
  it("una escena no puede enlazar fichas de otro libro que no está en su saga", async () => {
    await expect(
      withUser(app, alice, async (tx) => {
        const [ent] = await tx<{ id: string }[]>`
          INSERT INTO sunwriter.entities (project_id, group_id, name)
          SELECT project_id, id, 'Puerto' FROM sunwriter.entity_groups WHERE id = ${a.groupId} RETURNING id`;
        await tx`INSERT INTO sunwriter.scene_entities (scene_id, entity_id) VALUES (${a.sceneId}, ${ent.id})`;
      }),
    ).rejects.toMatchObject(CHECK_VIOLATION);
  });

  it("una ficha pertenece a un libro o a una saga, exactamente uno, y usa un grupo de ese mismo", async () => {
    for (const [project, series, group] of [
      [a.projectId, a.seriesId, a.sagaGroupId], // los dos
      [null, null, a.sagaGroupId], // ninguno
      [null, a.seriesId, a.groupId], // grupo de un libro en una ficha de saga
      [a.projectId, null, a.sagaGroupId], // grupo de la saga en una ficha de libro
    ]) {
      await expect(
        withUser(app, alice, (tx) => tx`
          INSERT INTO sunwriter.entities (project_id, series_id, group_id, name)
          VALUES (${project}, ${series}, ${group}, 'Mal')`),
      ).rejects.toMatchObject(CHECK_VIOLATION);
    }
    // El tipo tiene que ser del grupo de la ficha.
    await expect(
      withUser(app, alice, (tx) => tx`
        INSERT INTO sunwriter.entities (project_id, group_id, type_id, name)
        SELECT project_id, id, ${a.typeId}, 'Mal' FROM sunwriter.entity_groups WHERE id = ${a.groupId}`),
    ).rejects.toMatchObject(FK_VIOLATION);
  });

  it("borrar un libro suelto con fichas se lleva sus grupos y fichas", async () => {
    const left = await withUser(app, alice, async (tx) => {
      const [p] = await tx<{ id: string }[]>`INSERT INTO sunwriter.projects (title) VALUES ('Temporal') RETURNING id`;
      const groupId = await insertGroup(tx, { project_id: p.id });
      await tx`INSERT INTO sunwriter.entities (project_id, group_id, name) VALUES (${p.id}, ${groupId}, 'x')`;
      await tx`DELETE FROM sunwriter.projects WHERE id = ${p.id}`;
      return tx`SELECT 1 FROM sunwriter.entity_groups WHERE id = ${groupId}`;
    });
    expect(left).toHaveLength(0);
  });

  it("borrar una saga saca sus libros de ella (sin borrarlos) y elimina sus grupos y fichas", async () => {
    const result = await withUser(app, alice, async (tx) => {
      const [s] = await tx<{ id: string }[]>`INSERT INTO sunwriter.series (name) VALUES ('Saga temporal') RETURNING id`;
      const [p] = await tx<{ id: string }[]>`
        INSERT INTO sunwriter.projects (title, series_id, series_position) VALUES ('Libro', ${s.id}, 'a0') RETURNING id`;
      const groupId = await insertGroup(tx, { series_id: s.id });
      await tx`INSERT INTO sunwriter.entities (series_id, group_id, name) VALUES (${s.id}, ${groupId}, 'Ciudad')`;
      await tx`DELETE FROM sunwriter.series WHERE id = ${s.id}`;
      const [proj] = await tx<{ series_id: string | null; owner_id: string }[]>`
        SELECT series_id, owner_id FROM sunwriter.projects WHERE id = ${p.id}`;
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM sunwriter.entities WHERE series_id = ${s.id}`;
      return { proj, sagaEntities: n };
    });
    expect(result).toEqual({ proj: { series_id: null, owner_id: alice }, sagaEntities: 0 });
  });

  it("borrar una cuenta elimina todos sus manuscritos", async () => {
    const carol = await createUser();
    await seedManuscript(carol);
    await app`DELETE FROM sunwriter.users WHERE id = ${carol}`;
    const [{ n }] = await owner<{ n: number }[]>`
      SELECT (SELECT count(*) FROM sunwriter.projects WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.series WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.entity_groups WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.entity_types WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.entity_retired_fields WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.entities WHERE owner_id = ${carol})
           + (SELECT count(*) FROM sunwriter.user_preferences WHERE owner_id = ${carol}) AS n`;
    expect(Number(n)).toBe(0);
  });
});
