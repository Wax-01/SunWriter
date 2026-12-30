// Borrador de la plantilla de un grupo o de un tipo: agregar, quitar, mover, validar y volver a aplicar lo cambiado sobre
// la versión que guardó otro. Sin navegador.
import { outcomeUnknown, type ApiResult } from "../api/client";
import type { ApiError } from "@/i18n/auth-errors";
import type { FieldBuiltin, Template, TemplateField, TemplateFieldInput } from "./client";
import { fieldName, type BuiltinNames } from "./groups";

/** Los mismos límites que el servidor (src/server/entities/schemas.ts, que no se puede importar en el navegador). */
export const MAX_FIELDS = 50;
export const MAX_LABEL = 100;

/**
 * `id` identifica la fila en pantalla: la `key`, o uno provisional en los campos nuevos (sin `key`). `label` null: un
 * campo por defecto sin renombrar, que se muestra traducido.
 */
export type DraftField = { id: string; key?: string; label: string | null; builtin?: FieldBuiltin; type: TemplateField["type"] };

export const toDraft = (template: Template): DraftField[] => template.fields.map((f) => ({ id: f.key, ...f }));

/**
 * Lo que queda en `label` al escribir `typed`: volver a poner el nombre traducido de un campo que seguía sin renombrar
 * no lo fija, así se sigue traduciendo.
 */
export function typedLabel(base: Template, field: DraftField, typed: string, names: BuiltinNames): string | null {
  const before = base.fields.find((f) => f.key === field.key);
  return before?.label === null && typed === names.fields[before.builtin!] ? null : typed;
}

/** Las keys guardadas que el borrador ya no tiene. */
export const removedKeys = (base: Template, draft: readonly DraftField[]) =>
  base.fields.map((f) => f.key).filter((key) => !draft.some((f) => f.key === key));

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

/**
 * Errores por fila, sin distinguir mayúsculas. Como el servidor, un nombre repetido solo cuenta si lo trae un campo
 * nuevo o renombrado: lo que dejó una migración o una unión se puede conservar.
 */
export function validate(base: Template, fields: readonly DraftField[], names: BuiltinNames): Record<string, LabelError> {
  const before = new Map(base.fields.map((f) => [f.key, f.label]));
  const errors: Record<string, LabelError> = {};
  const seen = new Map<string, { id: string; changed: boolean }>();
  for (const field of fields) {
    const clean = (fieldName(field, names) ?? "").trim();
    const changed = !field.key || before.get(field.key) !== (field.label === null ? null : field.label.trim());
    if (!clean) errors[field.id] = "required";
    else if (clean.length > MAX_LABEL) errors[field.id] = "tooLong";
    const same = seen.get(clean.toLowerCase());
    if (clean && same && (changed || same.changed)) errors[changed ? field.id : same.id] = "duplicate";
    if (!same) seen.set(clean.toLowerCase(), { id: field.id, changed });
  }
  return errors;
}

/** Lo que se envía: solo key, label y type (`builtin` no lo admite la API). */
export const toPayload = (fields: readonly DraftField[]): TemplateFieldInput[] =>
  fields.map(({ key, label, type }) => ({ ...(key ? { key } : {}), label: label === null ? null : label.trim(), type }));

const clean = (label: string | null) => (label === null ? null : label.trim());

export function isDirty(base: Template, fields: readonly DraftField[]): boolean {
  return (
    base.fields.length !== fields.length ||
    base.fields.some((f, i) => f.key !== fields[i].key || f.label !== clean(fields[i].label) || f.type !== fields[i].type)
  );
}

const sameNew = (a: { label: string | null; type: string }, b: { label: string | null; type: string }) =>
  clean(a.label)?.toLowerCase() === clean(b.label)?.toLowerCase() && a.type === b.type;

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
    return !!old && (clean(f.label) !== old.label || f.type !== old.type);
  };

  let result: DraftField[] = toDraft(saved)
    .filter((f) => !(before.has(f.key!) && !mine.has(f.key!))) // quitados aquí
    .map((f) => {
      const edited = mine.get(f.key!);
      const old = before.get(f.key!);
      if (!edited || !old) return f;
      return {
        ...f,
        label: clean(edited.label) !== old.label ? edited.label : f.label,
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

  const lost = draft.filter((f) => f.key && !inSaved.has(f.key) && changedHere(f));
  return { fields: result, lost };
}

export type TemplateSaveResult =
  | { kind: "saved"; template: Template }
  | { kind: "conflict"; template: Template }
  | { kind: "error"; error: ApiError };

export async function saveTemplateDraft(
  api: { read: () => Promise<ApiResult<Template>>; save: (patch: { baseVersion: number; fields: TemplateFieldInput[] }) => Promise<ApiResult<Template>> },
  baseVersion: number,
  fields: readonly DraftField[],
): Promise<TemplateSaveResult> {
  const result = await api.save({ baseVersion, fields: toPayload(fields) });
  if (result.ok) return { kind: "saved", template: result.data };
  const { error } = result;
  const unsure = outcomeUnknown(error);
  if (error.code !== "version_conflict" && !unsure) return { kind: "error", error };

  const current = await api.read();
  if (!current.ok) return { kind: "error", error };
  // Sin respuesta clara: si lo guardado es lo que se envió, llegó.
  if (unsure && !isDirty(current.data, fields.map((f, i) => ({ ...f, key: f.key ?? current.data.fields[i]?.key })))) {
    return { kind: "saved", template: current.data };
  }
  if (unsure && current.data.version === baseVersion) return { kind: "error", error };
  return { kind: "conflict", template: current.data };
}
