// Operaciones sobre la estructura de fichas de un libro suelto o una saga, dentro de una transacción ya abierta:
// las usan las fichas, las sagas y el alta de libros.
import { generateKeyBetween } from "fractional-indexing";
import type { TransactionSql } from "postgres";
import { EntityError } from "./errors";
import * as repo from "./repository";
import {
  fieldNameKey, generateFieldKey, groupNameKey, MAX_GROUPS, MAX_TEMPLATE_FIELDS, MAX_TYPES, typeNameKey,
  type FieldBuiltin, type TemplateField,
} from "./schemas";

type Tx = TransactionSql;

export type Group = repo.GroupRow & { types: repo.TypeRow[] };

export const projectScope = (id: string): repo.Scope => ({ project_id: id, series_id: null });
export const seriesScope = (id: string): repo.Scope => ({ project_id: null, series_id: id });
export const scopeOf = (row: { project_id: string | null; series_id: string | null }): repo.Scope =>
  row.series_id ? seriesScope(row.series_id) : projectScope(row.project_id!);

/** Posición para añadir al final de una lista ya ordenada. */
export const positionAfter = (items: { position: string }[]) =>
  generateKeyBetween(items.at(-1)?.position ?? null, null);

const basicField = (builtin: FieldBuiltin, type: TemplateField["type"]): TemplateField =>
  ({ key: generateFieldKey(), label: null, type, builtin });

/** Todo libro suelto y toda saga nacen con el grupo "Personajes". */
export async function createDefaultGroup(tx: Tx, scope: repo.Scope): Promise<void> {
  await repo.insertGroup(tx, scope, {
    name: null, builtin: "characters", position: positionAfter([]),
    fields: [
      basicField("age", "text"), basicField("appearance", "long_text"),
      basicField("personality", "long_text"), basicField("origin", "long_text"),
    ],
  });
}

/** El grupo "Lugares" por defecto, al final. Solo lo usa la demo: los demás libros no nacen con él. */
export async function createPlacesGroup(tx: Tx, scope: repo.Scope): Promise<Group> {
  const groups = await repo.listGroups(tx, scope);
  const row = await repo.insertGroup(tx, scope, {
    name: null, builtin: "places", position: positionAfter(groups), fields: [basicField("description", "long_text")],
  });
  return { ...row, types: [] };
}

/** Los grupos en orden, cada uno con sus tipos en orden. */
export async function loadGroups(tx: Tx, scope: repo.Scope): Promise<Group[]> {
  const groups = await repo.listGroups(tx, scope);
  const types = await repo.listTypes(tx, groups.map((g) => g.id));
  return groups.map((g) => ({ ...g, types: types.filter((t) => t.group_id === g.id) }));
}

export type KnownField = Pick<repo.RetiredField, "label" | "builtin" | "type">;

/** Cómo se llama cada key: por las plantillas actuales y, si ya no está en ninguna, por lo que se anotó al quitarla. */
export async function fieldNames(tx: Tx, groups: Group[], keys: string[]): Promise<Map<string, KnownField>> {
  const names = new Map<string, KnownField>();
  for (const group of groups) {
    for (const f of [...group.fields, ...group.types.flatMap((t) => t.fields)]) {
      names.set(f.key, { label: f.label, builtin: f.builtin ?? null, type: f.type });
    }
  }
  for (const f of await repo.listRetiredFields(tx, keys.filter((k) => !names.has(k)))) names.set(f.key, f);
  return names;
}

export function limitError(limit: "groups" | "types" | "fields"): EntityError {
  const [max, message] = {
    groups: [MAX_GROUPS, `Se admiten como máximo ${MAX_GROUPS} grupos.`],
    types: [MAX_TYPES, `Un grupo admite como máximo ${MAX_TYPES} tipos.`],
    fields: [MAX_TEMPLATE_FIELDS, `Una plantilla admite como máximo ${MAX_TEMPLATE_FIELDS} campos.`],
  }[limit] as [number, string];
  return new EntityError("limit_reached", message, { limit, max });
}

const rekey = (fields: TemplateField[]) => fields.map((f) => ({ ...f, key: generateFieldKey() }));
/** Los campos de `source` cuyo nombre no está en `target`. */
const missingFields = (source: TemplateField[], target: TemplateField[]) => {
  const names = new Set(target.map(fieldNameKey));
  return source.filter((f) => !names.has(fieldNameKey(f)));
};

/**
 * Copia grupos, tipos y campos (nunca fichas) con keys nuevas: añade lo que falte por nombre y no quita ni
 * cambia nada. Con enforceLimits, si algo pasaría un límite se lanza el error y la transacción no copia nada.
 */
export async function copyGroups(
  tx: Tx, from: repo.Scope, to: repo.Scope, { enforceLimits }: { enforceLimits: boolean },
): Promise<void> {
  const check = (limit: "groups" | "types" | "fields", count: number) => {
    const max = { groups: MAX_GROUPS, types: MAX_TYPES, fields: MAX_TEMPLATE_FIELDS }[limit];
    if (enforceLimits && count > max) throw limitError(limit);
  };
  const source = await loadGroups(tx, from);
  const target = await loadGroups(tx, to);

  for (const group of source) {
    let found = target.find((g) => groupNameKey(g) === groupNameKey(group));
    if (!found) {
      check("groups", target.length + 1);
      check("fields", group.fields.length);
      const created = await repo.insertGroup(tx, to, {
        name: group.name, builtin: group.builtin, fields: rekey(group.fields), position: positionAfter(target),
      });
      found = { ...created, types: [] };
      target.push(found);
    } else {
      const missing = missingFields(group.fields, found.fields);
      if (missing.length > 0) {
        check("fields", found.fields.length + missing.length);
        await repo.updateGroup(tx, found.id, found.name, [...found.fields, ...rekey(missing)]);
      }
    }
    for (const type of group.types) {
      const same = found.types.find((t) => typeNameKey(t.name) === typeNameKey(type.name));
      if (!same) {
        check("types", found.types.length + 1);
        check("fields", type.fields.length);
        found.types.push(await repo.insertType(tx, {
          group_id: found.id, name: type.name, fields: rekey(type.fields), position: positionAfter(found.types),
        }));
      } else {
        const missing = missingFields(type.fields, same.fields);
        if (missing.length > 0) {
          check("fields", same.fields.length + missing.length);
          await repo.updateType(tx, same.id, same.name, [...same.fields, ...rekey(missing)]);
        }
      }
    }
  }
}

/**
 * El libro entra en la saga: sus grupos (y tipos y campos) de igual nombre se unen a los de la saga, los demás se
 * añaden al final, y sus fichas pasan a la saga con el mismo id. No se pierde ningún valor, y si se pasa un
 * límite se conserva todo. Las fichas del libro deben estar ya bloqueadas (ver lockProjectEntities).
 */
export async function mergeBookIntoSeries(tx: Tx, projectId: string, seriesId: string): Promise<void> {
  const book = await loadGroups(tx, projectScope(projectId));
  const series = await loadGroups(tx, seriesScope(seriesId));
  const groupIds = new Map<string, string>(); // grupo o tipo del libro -> el de la saga que lo absorbe
  const typeIds = new Map<string, string>();
  const keys = new Map<string, string>(); // key del libro -> key del campo de igual nombre en la saga

  /** Une dos plantillas: empareja por nombre y añade al final lo que no esté. */
  async function joinFields(source: TemplateField[], target: TemplateField[]) {
    const taken = new Set<string>();
    const added: TemplateField[] = [];
    const replaced: TemplateField[] = [];
    for (const field of source) {
      const same = target.find((f) => !taken.has(f.key) && fieldNameKey(f) === fieldNameKey(field));
      if (!same) added.push(field);
      else {
        taken.add(same.key);
        keys.set(field.key, same.key);
        replaced.push(field);
      }
    }
    await repo.retireFields(tx, replaced);
    return added.length > 0 ? [...target, ...added] : null;
  }

  for (const group of book) {
    const found = series.find((g) => groupNameKey(g) === groupNameKey(group));
    if (!found) {
      const position = positionAfter(series);
      await repo.moveGroupToScope(tx, group.id, seriesScope(seriesId), position);
      series.push({ ...group, position });
      continue;
    }
    groupIds.set(group.id, found.id);
    const joined = await joinFields(group.fields, found.fields);
    if (joined) await repo.updateGroup(tx, found.id, found.name, joined);
    for (const type of group.types) {
      const same = found.types.find((t) => typeNameKey(t.name) === typeNameKey(type.name));
      if (!same) {
        const created = await repo.insertType(tx, {
          group_id: found.id, name: type.name, fields: type.fields, position: positionAfter(found.types),
        });
        found.types.push(created);
        typeIds.set(type.id, created.id);
      } else {
        typeIds.set(type.id, same.id);
        const fields = await joinFields(type.fields, same.fields);
        if (fields) await repo.updateType(tx, same.id, same.name, fields);
      }
    }
  }

  for (const entity of await repo.listEntities(tx, projectScope(projectId))) {
    const extra = new Map(Object.entries(entity.extra));
    for (const [key, value] of Object.entries(entity.extra)) {
      const target = keys.get(key);
      if (target === undefined || extra.has(target)) continue;
      extra.delete(key);
      extra.set(target, value);
    }
    await repo.placeEntity(tx, entity.id, {
      ...seriesScope(seriesId),
      group_id: groupIds.get(entity.group_id) ?? entity.group_id,
      type_id: entity.type_id && (typeIds.get(entity.type_id) ?? entity.type_id),
      extra: Object.fromEntries(extra),
    });
  }
  for (const id of groupIds.keys()) await repo.deleteGroup(tx, id);
}
