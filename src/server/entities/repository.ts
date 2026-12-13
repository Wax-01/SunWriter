// Acceso a datos de fichas y plantillas. Como en el manuscrito, todo recibe la transacción de
// withUser(): RLS filtra por dueño, así que no hay owner_id en los WHERE y lo ajeno "no existe".
import type { TransactionSql } from "postgres";
import type { EntityKind, TemplateField } from "./schemas";

type Tx = TransactionSql;

export type EntityRow = {
  id: string; kind: EntityKind; project_id: string | null; series_id: string | null; name: string;
  description: string | null; age: string | null; appearance: string | null; personality: string | null;
  origin: string | null; extra: Record<string, string>; version: number; created_at: Date; updated_at: Date;
};
/** Lo que se puede cambiar en una ficha. */
export type EntityValues = Pick<
  EntityRow, "name" | "description" | "age" | "appearance" | "personality" | "origin" | "extra"
>;
export type TemplateRow = { fields: TemplateField[]; version: number };

const COLUMNS = [
  "id", "kind", "project_id", "series_id", "name", "description", "age", "appearance", "personality",
  "origin", "extra", "version", "created_at", "updated_at",
];

// JSONB con tx.json(), nunca JSON.stringify (ver ADR 0003).
const json = (tx: Tx, value: unknown) => tx.json(value as Parameters<Tx["json"]>[0]);

// --- Libros y sagas (solo lo necesario para colgar y listar fichas) ----------------------

// FOR KEY SHARE: si se va a insertar una ficha, el libro o la saga no se pueden borrar entretanto.
export async function findProject(tx: Tx, id: string): Promise<{ series_id: string | null } | null> {
  const [row] = await tx<{ series_id: string | null }[]>`
    SELECT series_id FROM sunwriter.projects WHERE id = ${id} FOR KEY SHARE`;
  return row ?? null;
}

export async function seriesExists(tx: Tx, id: string): Promise<boolean> {
  return (await tx`SELECT id FROM sunwriter.series WHERE id = ${id} FOR KEY SHARE`).length === 1;
}

// --- Fichas -------------------------------------------------------------------------------

const ofKind = (tx: Tx, kind: EntityKind | undefined) => (kind ? tx`AND kind = ${kind}` : tx``);

export async function listByProject(tx: Tx, projectId: string, kind?: EntityKind): Promise<EntityRow[]> {
  return tx<EntityRow[]>`
    SELECT ${tx(COLUMNS)} FROM sunwriter.entities
    WHERE project_id = ${projectId} ${ofKind(tx, kind)}
    ORDER BY lower(name), name, id`;
}

export async function listBySeries(tx: Tx, seriesId: string, kind?: EntityKind): Promise<EntityRow[]> {
  return tx<EntityRow[]>`
    SELECT ${tx(COLUMNS)} FROM sunwriter.entities
    WHERE series_id = ${seriesId} ${ofKind(tx, kind)}
    ORDER BY lower(name), name, id`;
}

/** Las del libro y, si está en una saga, las de la saga; primero las del libro. */
export async function listAvailable(
  tx: Tx, projectId: string, seriesId: string | null, kind?: EntityKind,
): Promise<EntityRow[]> {
  const inSeries = seriesId ? tx`OR series_id = ${seriesId}` : tx``;
  return tx<EntityRow[]>`
    SELECT ${tx(COLUMNS)} FROM sunwriter.entities
    WHERE (project_id = ${projectId} ${inSeries}) ${ofKind(tx, kind)}
    ORDER BY (project_id IS NULL), lower(name), name, id`;
}

export async function getEntity(tx: Tx, id: string): Promise<EntityRow | null> {
  const [row] = await tx<EntityRow[]>`SELECT ${tx(COLUMNS)} FROM sunwriter.entities WHERE id = ${id}`;
  return row ?? null;
}

export async function insertEntity(
  tx: Tx, owner: { project_id: string } | { series_id: string }, kind: EntityKind, values: EntityValues,
): Promise<EntityRow> {
  const [row] = await tx<EntityRow[]>`
    INSERT INTO sunwriter.entities ${tx({ ...owner, kind, ...values, extra: json(tx, values.extra) })}
    RETURNING ${tx(COLUMNS)}`;
  return row;
}

/** Bloqueo optimista: null si la ficha ya no existe o su versión no es baseVersion. */
export async function updateEntity(
  tx: Tx, id: string, baseVersion: number, values: EntityValues,
): Promise<EntityRow | null> {
  const [row] = await tx<EntityRow[]>`
    UPDATE sunwriter.entities
    SET ${tx({ ...values, extra: json(tx, values.extra) })}, version = version + 1
    WHERE id = ${id} AND version = ${baseVersion}
    RETURNING ${tx(COLUMNS)}`;
  return row ?? null;
}

export async function deleteEntity(tx: Tx, id: string): Promise<boolean> {
  return (await tx`DELETE FROM sunwriter.entities WHERE id = ${id}`).count === 1;
}

// --- Plantillas ---------------------------------------------------------------------------

/** Con lock, la plantilla no puede cambiar hasta que termine la transacción que valida contra ella. */
export async function getTemplate(tx: Tx, kind: EntityKind, { lock = false } = {}): Promise<TemplateRow | null> {
  const [row] = await tx<TemplateRow[]>`
    SELECT fields, version FROM sunwriter.entity_templates WHERE kind = ${kind} ${lock ? tx`FOR SHARE` : tx``}`;
  return row ?? null;
}

/** null si otra transacción creó la plantilla antes. */
export async function insertTemplate(tx: Tx, kind: EntityKind, fields: TemplateField[]): Promise<TemplateRow | null> {
  const [row] = await tx<TemplateRow[]>`
    INSERT INTO sunwriter.entity_templates (kind, fields) VALUES (${kind}, ${json(tx, fields)})
    ON CONFLICT (owner_id, kind) DO NOTHING
    RETURNING fields, version`;
  return row ?? null;
}

export async function updateTemplate(
  tx: Tx, kind: EntityKind, baseVersion: number, fields: TemplateField[],
): Promise<TemplateRow | null> {
  const [row] = await tx<TemplateRow[]>`
    UPDATE sunwriter.entity_templates SET fields = ${json(tx, fields)}, version = version + 1
    WHERE kind = ${kind} AND version = ${baseVersion}
    RETURNING fields, version`;
  return row ?? null;
}
