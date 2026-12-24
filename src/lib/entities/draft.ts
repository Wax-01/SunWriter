// Borrador de una ficha: lo que la persona cambió sobre lo guardado, cómo se envía y qué pasa al chocar. Sin
// navegador. Un campo se identifica por su nombre ("name", "age"…) o, si es de la plantilla, por su `key`.
import { BASIC_FIELDS, type BasicField } from "../editor/entity-fields";
import { outcomeUnknown } from "../api/client";
import type { ApiError } from "@/i18n/auth-errors";
import type { Entity, EntityEditApi, EntityPatch } from "./client";

/** Solo los campos cambiados. Un texto vacío es «vaciar el campo». */
export type Edits = Readonly<Record<string, string>>;

const isBasic = (entity: Entity, id: string): id is BasicField => (BASIC_FIELDS[entity.kind] as readonly string[]).includes(id);
const isOwn = (entity: Entity, id: string) => id === "name" || isBasic(entity, id);

/** Como lo guarda el servidor: el nombre sin espacios sobrantes, y un texto en blanco es un campo vacío. */
const normalize = (id: string, value: string) => (id === "name" ? value.trim() : value.trim() ? value : "");

export function storedValue(entity: Entity, id: string): string {
  if (id === "name") return entity.name;
  if (isBasic(entity, id)) return entity[id] ?? "";
  return Object.hasOwn(entity.extra, id) ? entity.extra[id] : "";
}

/** Lo que se ve en el campo. */
export const fieldValue = (entity: Entity, edits: Edits, id: string) => edits[id] ?? storedValue(entity, id);

const changed = (entity: Entity, id: string, value: string) => normalize(id, value) !== storedValue(entity, id);

/** Apunta lo escrito. El texto se guarda tal cual (se puede estar escribiendo un espacio); volver al valor guardado lo quita. */
export function setField(entity: Entity, edits: Edits, id: string, value: string): Edits {
  const next = { ...edits };
  if (value === storedValue(entity, id)) delete next[id];
  else next[id] = value;
  return next;
}

/** Deja solo lo que todavía difiere de lo guardado: tras guardar, o sobre la versión que guardó otro. */
export function rebase(saved: Entity, edits: Edits): Edits {
  return Object.fromEntries(Object.entries(edits).filter(([id, value]) => changed(saved, id, value)));
}

/** Los campos que se van a guardar. Un valor de un campo que ya no está en la plantilla solo se puede borrar. */
function sendable(entity: Entity, edits: Edits, templateKeys: ReadonlySet<string>): [string, string][] {
  return Object.entries(edits)
    .map(([id, value]): [string, string] => [id, normalize(id, value)])
    .filter(([id, value]) => value !== storedValue(entity, id) && (isOwn(entity, id) || templateKeys.has(id) || value === ""));
}

/** El cuerpo del PATCH: solo lo cambiado, `null` al vaciar y `extra` solo con las keys tocadas. null si no hay nada. */
export function buildPatch(entity: Entity, edits: Edits, templateKeys: ReadonlySet<string>): EntityPatch | null {
  const fields = sendable(entity, edits, templateKeys);
  if (fields.length === 0) return null;
  const patch: Record<string, unknown> = { baseVersion: entity.version };
  const extra: Record<string, string | null> = {};
  for (const [id, value] of fields) {
    if (id === "name") patch.name = value;
    else if (isBasic(entity, id)) patch[id] = value || null;
    else extra[id] = value || null;
  }
  if (Object.keys(extra).length > 0) patch.extra = extra;
  return patch as EntityPatch;
}

export type Difference = { id: string; mine: string; saved: string };

/**
 * Lo que se compara ante un conflicto: los campos cambiados aquí que no coinciden con lo guardado y se pueden enviar. El
 * texto de un campo que ya no está en la plantilla queda fuera: elegir «lo mío» no lo guardaría.
 */
export function differences(saved: Entity, edits: Edits, templateKeys: ReadonlySet<string>): Difference[] {
  const ids = new Set(sendable(saved, edits, templateKeys).map(([id]) => id));
  return Object.entries(edits)
    .filter(([id]) => ids.has(id))
    .map(([id, mine]) => ({ id, mine, saved: storedValue(saved, id) }));
}

/**
 * «Usar lo guardado»: descarta lo comparado y las marcas de borrado. Lo escrito en campos que ya no están en la plantilla
 * no entraba en la comparación y se conserva.
 */
export function takeSaved(entity: Entity, edits: Edits, templateKeys: ReadonlySet<string>): { edits: Edits; removed: Removed } {
  const written = Object.entries(edits).filter(([id, value]) => !isOwn(entity, id) && !templateKeys.has(id) && value.trim());
  return { edits: Object.fromEntries(written), removed: new Set() };
}

/** Keys de valores fuera de la plantilla que se pidió borrar. Van aparte: así «No borrar» recupera lo escrito. */
export type Removed = ReadonlySet<string>;

/** Lo que se guardaría: lo escrito, con lo marcado para borrar vacío. */
export const withRemovals = (edits: Edits, removed: Removed): Edits => ({
  ...edits,
  ...Object.fromEntries([...removed].map((key) => [key, ""])),
});

export type Orphan = {
  key: string;
  /** Lo que se ve: lo escrito sin guardar o, si no hay, lo guardado. */
  value: string;
  /** El valor de la ficha; "" si nunca se guardó. */
  stored: string;
  /** Lo que se ve no es lo guardado: el campo desapareció mientras se escribía. */
  unsaved: boolean;
  /** Se borrará al guardar. */
  removing: boolean;
};

/** Valores de campos que ya no están en la plantilla. Son de solo lectura: se copian o se borran. */
export function orphanValues(entity: Entity, edits: Edits, removed: Removed, templateKeys: ReadonlySet<string>): Orphan[] {
  const keys = new Set([...Object.keys(entity.extra), ...Object.keys(edits).filter((id) => !isOwn(entity, id))]);
  return [...keys]
    .filter((key) => !templateKeys.has(key))
    .map((key) => {
      const stored = storedValue(entity, key);
      const typed = edits[key];
      const written = typed === undefined ? "" : normalize(key, typed);
      const unsaved = written !== "" && written !== stored;
      // Un campo que se había vaciado antes de desaparecer también queda pendiente de borrar.
      const removing = removed.has(key) || (typed !== undefined && written === "" && stored !== "");
      return { key, value: unsaved ? written : stored, stored, unsaved, removing };
    })
    .filter((orphan) => orphan.value !== "");
}

/** «No borrar»: quita la marca y, si el borrado venía de haber vaciado el campo, ese vaciado. */
export function keepOrphan(edits: Edits, removed: Removed, key: string): { edits: Edits; removed: Removed } {
  const next = { ...edits };
  if (next[key] !== undefined && !next[key].trim()) delete next[key];
  return { edits: next, removed: new Set([...removed].filter((k) => k !== key)) };
}

/**
 * El borrador tras leer lo guardado. `applied`: se acaba de guardar, así que lo marcado para borrar ya está hecho (y lo
 * escrito en esas keys se descarta). Lo que no se pudo enviar sigue en el borrador.
 */
export function afterSave(entity: Entity, edits: Edits, removed: Removed, applied: boolean) {
  const kept = applied ? Object.fromEntries(Object.entries(edits).filter(([id]) => !removed.has(id))) : edits;
  return { edits: rebase(entity, kept), removed: applied ? new Set<string>() : removed };
}

export type SaveResult =
  | { kind: "saved"; entity: Entity }
  /** `unsure`: no hubo respuesta clara y lo guardado no tiene lo escrito. */
  | { kind: "conflict"; entity: Entity; unsure: boolean }
  | { kind: "gone" }
  | { kind: "nothing" }
  | { kind: "error"; error: ApiError };

export async function saveDraft(
  api: Pick<EntityEditApi, "get" | "update">,
  entity: Entity,
  edits: Edits,
  templateKeys: ReadonlySet<string>,
): Promise<SaveResult> {
  const patch = buildPatch(entity, edits, templateKeys);
  if (!patch) return { kind: "nothing" };
  const result = await api.update(entity.id, patch);
  if (result.ok) return { kind: "saved", entity: result.data };
  const { error } = result;
  if (error.status === 404) return { kind: "gone" };
  const unsure = outcomeUnknown(error);
  if (error.code !== "version_conflict" && !unsure) return { kind: "error", error };

  const current = await api.get(entity.id);
  if (!current.ok) return current.error.status === 404 ? { kind: "gone" } : { kind: "error", error };
  const sent = Object.fromEntries(sendable(entity, edits, templateKeys));
  if (unsure && differences(current.data, sent, templateKeys).length === 0) return { kind: "saved", entity: current.data };
  return { kind: "conflict", entity: current.data, unsure };
}
