// Acceso a datos de fichas, grupos y tipos. Como en el manuscrito, todo recibe la transacción de withUser():
// RLS filtra por dueño, así que no hay owner_id en los WHERE y lo ajeno "no existe".
import type { TransactionSql } from "postgres";
import type { GroupBuiltin, TemplateField } from "./schemas";

type Tx = TransactionSql;

/** De quién son los grupos y las fichas: un libro suelto o una saga. */
export type Scope = { project_id: string; series_id: null } | { project_id: null; series_id: string };

export type EntityRow = {
  id: string; group_id: string; type_id: string | null; project_id: string | null; series_id: string | null;
  name: string; extra: Record<string, string>; version: number; created_at: Date; updated_at: Date;
};
export type GroupRow = {
  id: string; project_id: string | null; series_id: string | null; name: string | null;
  builtin: GroupBuiltin | null; fields: TemplateField[]; position: string; version: number;
};
export type TypeRow = {
  id: string; group_id: string; name: string; fields: TemplateField[]; position: string; version: number;
};
export type RetiredField = Omit<TemplateField, "builtin"> & { builtin: TemplateField["builtin"] | null };

const ENTITY = [
  "id", "group_id", "type_id", "project_id", "series_id", "name", "extra", "version", "created_at", "updated_at",
];
const GROUP = ["id", "project_id", "series_id", "name", "builtin", "fields", "position", "version"];
const TYPE = ["id", "group_id", "name", "fields", "position", "version"];

// JSONB con tx.json(), nunca JSON.stringify (ver ADR 0003).
const json = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);

const inScope = (tx: Tx, scope: Scope) =>
  scope.series_id ? tx`series_id = ${scope.series_id}` : tx`project_id = ${scope.project_id}`;

/**
 * Serializa lo que cambia la estructura de una cuenta (grupos, tipos, entrar y salir de una saga, en modo
 * "exclusive") con lo que depende de ella: leer, crear y editar fichas y borrar un libro, en modo "shared". Un
 * solo cerrojo por cuenta, tomado al principio de la transacción. El autoguardado NO lo toma: quien bloquee filas
 * que él también bloquea tiene que seguir su orden (fichas por id, escenas por id y el libro).
 */
export async function lockStructure(tx: Tx, mode: "shared" | "exclusive"): Promise<void> {
  const key = tx`hashtextextended(current_setting('app.user_id'), 727003)`;
  if (mode === "shared") await tx`SELECT pg_advisory_xact_lock_shared(${key})`;
  else await tx`SELECT pg_advisory_xact_lock(${key})`;
}

// --- Libros y sagas (solo lo necesario para colgar y listar) ---------------------------------

export async function findProject(tx: Tx, id: string): Promise<{ id: string; series_id: string | null } | null> {
  const [row] = await tx<{ id: string; series_id: string | null }[]>`
    SELECT id, series_id FROM sunwriter.projects WHERE id = ${id} FOR KEY SHARE`;
  return row ?? null;
}

export async function findSeries(tx: Tx, id: string): Promise<{ id: string } | null> {
  const [row] = await tx<{ id: string }[]>`SELECT id FROM sunwriter.series WHERE id = ${id} FOR KEY SHARE`;
  return row ?? null;
}

// --- Fichas -------------------------------------------------------------------------------

export async function listEntities(tx: Tx, scope: Scope, groupId?: string): Promise<EntityRow[]> {
  const ofGroup = groupId ? tx`AND group_id = ${groupId}` : tx``;
  return tx<EntityRow[]>`
    SELECT ${tx(ENTITY)} FROM sunwriter.entities
    WHERE ${inScope(tx, scope)} ${ofGroup}
    ORDER BY lower(name), name, id`;
}

export async function getEntity(tx: Tx, id: string): Promise<EntityRow | null> {
  const [row] = await tx<EntityRow[]>`SELECT ${tx(ENTITY)} FROM sunwriter.entities WHERE id = ${id}`;
  return row ?? null;
}

export async function insertEntity(
  tx: Tx, scope: Scope, values: Pick<EntityRow, "name" | "group_id" | "type_id" | "extra">,
): Promise<EntityRow> {
  const [row] = await tx<EntityRow[]>`
    INSERT INTO sunwriter.entities ${tx({ ...scope, ...values, extra: json(tx, values.extra) })}
    RETURNING ${tx(ENTITY)}`;
  return row;
}

/** Bloqueo optimista: null si la ficha ya no existe o su versión no es baseVersion. */
export async function updateEntity(
  tx: Tx, id: string, baseVersion: number, values: Pick<EntityRow, "name" | "group_id" | "type_id" | "extra">,
): Promise<EntityRow | null> {
  const [row] = await tx<EntityRow[]>`
    UPDATE sunwriter.entities
    SET ${tx({ ...values, extra: json(tx, values.extra) })}, version = version + 1
    WHERE id = ${id} AND version = ${baseVersion}
    RETURNING ${tx(ENTITY)}`;
  return row ?? null;
}

/** Recoloca una ficha (cambio de grupo, tipo o saga). Sube la versión: quien la tenga abierta debe recargar. */
export async function placeEntity(
  tx: Tx, id: string, values: Pick<EntityRow, "group_id" | "type_id" | "extra" | "project_id" | "series_id">,
): Promise<void> {
  await tx`
    UPDATE sunwriter.entities
    SET ${tx({ ...values, extra: json(tx, values.extra) })}, version = version + 1
    WHERE id = ${id}`;
}

export async function deleteEntity(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.entities WHERE id = ${id}`).count === 1;
}

export async function seriesHasEntities(tx: Tx, seriesId: string): Promise<boolean> {
  return (await tx`SELECT 1 FROM sunwriter.entities WHERE series_id = ${seriesId} LIMIT 1`).length === 1;
}

/** En cuántas fichas tiene texto cada una de esas keys. */
export async function countValues(tx: Tx, scope: Scope, keys: string[]): Promise<Record<string, number>> {
  const rows = await tx<{ key: string; n: number }[]>`
    SELECT x.key, count(*)::int AS n
    FROM sunwriter.entities e CROSS JOIN LATERAL jsonb_each_text(e.extra) AS x
    WHERE ${inScope(tx, scope)} AND x.key = ANY(${keys}::text[]) AND btrim(x.value) <> ''
    GROUP BY x.key`;
  return Object.fromEntries(rows.map((r) => [r.key, r.n]));
}

// --- Grupos y tipos -------------------------------------------------------------------------

export async function listGroups(tx: Tx, scope: Scope): Promise<GroupRow[]> {
  return tx<GroupRow[]>`
    SELECT ${tx(GROUP)} FROM sunwriter.entity_groups WHERE ${inScope(tx, scope)} ORDER BY position, id`;
}

export async function listTypes(tx: Tx, groupIds: string[]): Promise<TypeRow[]> {
  return tx<TypeRow[]>`
    SELECT ${tx(TYPE)} FROM sunwriter.entity_types WHERE group_id = ANY(${groupIds}::uuid[]) ORDER BY position, id`;
}

export async function getGroup(tx: Tx, id: string): Promise<GroupRow | null> {
  const [row] = await tx<GroupRow[]>`SELECT ${tx(GROUP)} FROM sunwriter.entity_groups WHERE id = ${id}`;
  return row ?? null;
}

export async function getType(tx: Tx, id: string): Promise<TypeRow | null> {
  const [row] = await tx<TypeRow[]>`SELECT ${tx(TYPE)} FROM sunwriter.entity_types WHERE id = ${id}`;
  return row ?? null;
}

export async function insertGroup(
  tx: Tx, scope: Scope, values: Pick<GroupRow, "name" | "builtin" | "fields" | "position">,
): Promise<GroupRow> {
  const [row] = await tx<GroupRow[]>`
    INSERT INTO sunwriter.entity_groups ${tx({ ...scope, ...values, fields: json(tx, values.fields) })}
    RETURNING ${tx(GROUP)}`;
  return row;
}

export async function insertType(
  tx: Tx, values: Pick<TypeRow, "group_id" | "name" | "fields" | "position">,
): Promise<TypeRow> {
  const [row] = await tx<TypeRow[]>`
    INSERT INTO sunwriter.entity_types ${tx({ ...values, fields: json(tx, values.fields) })}
    RETURNING ${tx(TYPE)}`;
  return row;
}

/** Cambia nombre y plantilla y sube la versión. Un grupo renombrado deja de ser "por defecto". */
export async function updateGroup(tx: Tx, id: string, name: string | null, fields: TemplateField[]): Promise<GroupRow> {
  const [row] = await tx<GroupRow[]>`
    UPDATE sunwriter.entity_groups
    SET name = ${name}, builtin = CASE WHEN ${name}::text IS NULL THEN builtin END, fields = ${json(tx, fields)},
        version = version + 1
    WHERE id = ${id}
    RETURNING ${tx(GROUP)}`;
  return row;
}

export async function updateType(tx: Tx, id: string, name: string, fields: TemplateField[]): Promise<TypeRow> {
  const [row] = await tx<TypeRow[]>`
    UPDATE sunwriter.entity_types SET name = ${name}, fields = ${json(tx, fields)}, version = version + 1
    WHERE id = ${id}
    RETURNING ${tx(TYPE)}`;
  return row;
}

export async function setGroupPosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.entity_groups SET position = ${position} WHERE id = ${id}`;
}

export async function setTypePosition(tx: Tx, id: string, position: string): Promise<void> {
  await tx`UPDATE sunwriter.entity_types SET position = ${position} WHERE id = ${id}`;
}

/** Cambia de saga o libro un grupo entero (con sus tipos). Sus fichas las recoloca quien llama. */
export async function moveGroupToScope(tx: Tx, id: string, scope: Scope, position: string): Promise<void> {
  await tx`UPDATE sunwriter.entity_groups SET ${tx({ ...scope, position })} WHERE id = ${id}`;
}

export async function deleteGroup(tx: Tx, id: string): Promise<void> {
  await tx`DELETE FROM sunwriter.entity_groups WHERE id = ${id}`;
}

export async function deleteType(tx: Tx, id: string): Promise<void> {
  await tx`DELETE FROM sunwriter.entity_types WHERE id = ${id}`;
}

// --- Nombres de campos quitados -------------------------------------------------------------

export async function retireFields(tx: Tx, fields: TemplateField[]): Promise<void> {
  for (const { key, label, type, builtin } of fields) {
    await tx`
      INSERT INTO sunwriter.entity_retired_fields (key, label, builtin, type)
      VALUES (${key}, ${label}, ${label === null ? builtin! : null}, ${type})
      ON CONFLICT (owner_id, key) DO NOTHING`;
  }
}

export async function listRetiredFields(tx: Tx, keys: string[]): Promise<RetiredField[]> {
  if (keys.length === 0) return [];
  return tx<RetiredField[]>`
    SELECT key, label, builtin, type FROM sunwriter.entity_retired_fields WHERE key = ANY(${keys}::text[])`;
}

/** Bloquea fichas antes de cambiarlas en bloque, por id: el mismo orden que el autoguardado. */
export async function lockEntities(tx: Tx, ids: string[]): Promise<void> {
  await tx`SELECT id FROM sunwriter.entities WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR NO KEY UPDATE`;
}

/** Lo mismo con todas las de un libro; devuelve sus ids. Va antes de bloquear sus escenas y el libro. */
export async function lockProjectEntities(tx: Tx, projectId: string): Promise<string[]> {
  return (await tx<{ id: string }[]>`
    SELECT id FROM sunwriter.entities WHERE project_id = ${projectId} ORDER BY id FOR NO KEY UPDATE`).map((r) => r.id);
}

export const seriesExists = async (tx: Tx, id: string): Promise<boolean> => (await findSeries(tx, id)) !== null;
