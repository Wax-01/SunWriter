// Borrador de la plantilla de un tipo de ficha: agregar, quitar, mover, validar y volver a aplicar lo cambiado sobre la
// versión que guardó otro. Sin navegador.
import { outcomeUnknown } from "../api/client";
import type { ApiError } from "@/i18n/auth-errors";
import type { EntityEditApi, EntityKind, Template, TemplateField, TemplateFieldInput } from "./client";

/** Los mismos límites que el servidor (src/server/entities/schemas.ts, que no se puede importar en el navegador). */
export const MAX_FIELDS = 50;
export const MAX_LABEL = 100;

/** `id` identifica la fila en pantalla: la `key`, o uno provisional en los campos nuevos (sin `key`). */
export type DraftField = { id: string; key?: string; label: string; type: TemplateField["type"] };

export const toDraft = (template: Template): DraftField[] => template.fields.map((f) => ({ id: f.key, ...f }));

export function addField(fields: readonly DraftField[], id: string): DraftField[] {
  return fields.length >= MAX_FIELDS ? [...fields] : [...fields, { id, label: "", type: "text" }];
}

/** Agrega de una vez los nombres pegados, como texto largo y sin pasar del máximo. */
export function addFields(fields: readonly DraftField[], added: readonly { id: string; label: string }[]): DraftField[] {
  const fits = added.slice(0, Math.max(0, MAX_FIELDS - fields.length));
  return [...fields, ...fits.map(({ id, label }): DraftField => ({ id, label, type: "long_text" }))];
}

export const removeField = (fields: readonly DraftField[], id: string) => fields.filter((f) => f.id !== id);

export const changeField = (fields: readonly DraftField[], id: string, patch: Partial<Pick<DraftField, "label" | "type">>) =>
  fields.map((f) => (f.id === id ? { ...f, ...patch } : f));

/** -1 sube, 1 baja. En el borde no cambia nada. */
export function moveField(fields: readonly DraftField[], id: string, by: -1 | 1): DraftField[] {
  const next = [...fields];
  const from = next.findIndex((f) => f.id === id);
  const to = from + by;
  if (from === -1 || to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

export type LabelError = "required" | "tooLong" | "duplicate";

/** Errores por fila. La repetida es la segunda, sin distinguir mayúsculas (como en el servidor). */
export function validate(fields: readonly DraftField[]): Record<string, LabelError> {
  const errors: Record<string, LabelError> = {};
  const seen = new Set<string>();
  for (const { id, label } of fields) {
    const clean = label.trim();
    if (!clean) errors[id] = "required";
    else if (clean.length > MAX_LABEL) errors[id] = "tooLong";
    else if (seen.has(clean.toLowerCase())) errors[id] = "duplicate";
    seen.add(clean.toLowerCase());
  }
  return errors;
}

export const toPayload = (fields: readonly DraftField[]): TemplateFieldInput[] =>
  fields.map(({ key, label, type }) => ({ ...(key ? { key } : {}), label: label.trim(), type }));

export function isDirty(base: Template, fields: readonly DraftField[]): boolean {
  return (
    base.fields.length !== fields.length ||
    base.fields.some((f, i) => f.key !== fields[i].key || f.label !== fields[i].label.trim() || f.type !== fields[i].type)
  );
}

const sameNew = (a: { label: string; type: string }, b: { label: string; type: string }) =>
  a.label.trim().toLowerCase() === b.label.trim().toLowerCase() && a.type === b.type;

/**
 * Aplica sobre `saved` lo que se cambió respecto a `base`. Lo que no se tocó queda como lo dejó el otro. `lost`: campos
 * cambiados aquí que el otro quitó (no se pueden recuperar: el servidor ya no conoce su key).
 */
export function rebaseTemplate(base: Template, draft: readonly DraftField[], saved: Template) {
  const before = new Map(base.fields.map((f) => [f.key, f]));
  const mine = new Map(draft.flatMap((f) => (f.key ? [[f.key, f] as const] : [])));
  const inSaved = new Set(saved.fields.map((f) => f.key));
  const changedHere = (f: DraftField) => {
    const old = before.get(f.key!);
    return !!old && (f.label.trim() !== old.label || f.type !== old.type);
  };

  let result: DraftField[] = toDraft(saved)
    .filter((f) => !(before.has(f.key!) && !mine.has(f.key!))) // quitados aquí
    .map((f) => {
      const edited = mine.get(f.key!);
      const old = before.get(f.key!);
      if (!edited || !old) return f;
      return {
        ...f,
        label: edited.label.trim() !== old.label ? edited.label : f.label,
        type: edited.type !== old.type ? edited.type : f.type,
      };
    });

  // El orden de aquí solo manda si se movió algo: se comparan los campos que están en los dos.
  const shared = base.fields.map((f) => f.key).filter((key) => mine.has(key));
  const sharedMine = draft.flatMap((f) => (f.key && before.has(f.key) ? [f.key] : []));
  if (shared.join() !== sharedMine.join()) {
    const byKey = new Map(result.map((f) => [f.key!, f]));
    const order = sharedMine.filter((key) => byKey.has(key));
    const movable = new Set(order);
    let next = 0;
    result = result.map((f) => (movable.has(f.key!) ? byKey.get(order[next++])! : f));
  }

  // Los nuevos de aquí, detrás del campo que tenían delante. Si el otro guardado ya los trae, no se repiten.
  draft.forEach((field, index) => {
    if (field.key) return;
    if (saved.fields.some((f) => !before.has(f.key) && sameNew(f, field))) return;
    const previous = draft.slice(0, index).findLast((p) => result.some((r) => r.id === p.id));
    const at = previous ? result.findIndex((r) => r.id === previous.id) + 1 : 0;
    result.splice(at, 0, field);
  });

  const lost = draft.filter((f) => f.key && !inSaved.has(f.key) && changedHere(f)).map((f) => f.label);
  return { fields: result, lost };
}

export type TemplateSaveResult =
  | { kind: "saved"; template: Template }
  | { kind: "conflict"; template: Template }
  | { kind: "error"; error: ApiError };

export async function saveTemplateDraft(
  api: Pick<EntityEditApi, "getTemplate" | "saveTemplate">,
  entityKind: EntityKind,
  baseVersion: number,
  fields: readonly DraftField[],
): Promise<TemplateSaveResult> {
  const result = await api.saveTemplate(entityKind, baseVersion, toPayload(fields));
  if (result.ok) return { kind: "saved", template: result.data };
  const { error } = result;
  const unsure = outcomeUnknown(error);
  if (error.code !== "version_conflict" && !unsure) return { kind: "error", error };

  const current = await api.getTemplate(entityKind);
  if (!current.ok) return { kind: "error", error };
  // Sin respuesta clara: si lo guardado es lo que se envió, llegó.
  if (unsure && !isDirty(current.data, fields.map((f, i) => ({ ...f, key: f.key ?? current.data.fields[i]?.key })))) {
    return { kind: "saved", template: current.data };
  }
  if (unsure && current.data.version === baseVersion) return { kind: "error", error };
  return { kind: "conflict", template: current.data };
}
