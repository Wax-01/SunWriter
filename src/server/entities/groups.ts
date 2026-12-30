// Casos de uso de los grupos de fichas y sus tipos. Los de un libro de saga son los de la saga.
import { generateKeyBetween } from "fractional-indexing";
import type { TransactionSql } from "postgres";
import type { MoveTarget } from "../manuscript/service";
import { conflict, EntityError, notFound, isNameClash } from "./errors";
import * as repo from "./repository";
import {
  groupNameKey, InvalidTemplateError, MAX_GROUPS, MAX_TYPES, relocateValues, resolveTemplate, typeNameKey,
  type TemplateField, type TemplateFieldInput, type UpdateTemplateInput,
} from "./schemas";
import {
  copyGroups, createPlacesGroup, fieldNames, limitError, loadGroups, positionAfter, projectScope, scopeOf, seriesScope,
  type Group,
} from "./structure";

type Tx = TransactionSql;
type As = <T>(userId: string, fn: (tx: Tx) => Promise<T>) => Promise<T>;

export const groupNotFound = () => notFound("Grupo no encontrado.");
export const typeNotFound = () => notFound("Tipo no encontrado.");
const duplicate = (what: string, name: string) =>
  new EntityError("duplicate_name", `Ya hay un ${what} llamado "${name}".`);

const typeView = ({ id, group_id, name, fields, version }: repo.TypeRow) => ({ id, group_id, name, fields, version });
const groupView = ({ id, project_id, series_id, name, builtin, fields, version, types }: Group) =>
  ({ id, project_id, series_id, name, builtin, fields, version, types: types.map(typeView) });

/** Los grupos que usa un libro: los suyos, o los de su saga. */
export async function projectStructureScope(tx: Tx, projectId: string): Promise<repo.Scope> {
  const project = await repo.findProject(tx, projectId);
  if (!project) throw notFound("Libro no encontrado.");
  return project.series_id ? seriesScope(project.series_id) : projectScope(project.id);
}

export async function seriesStructureScope(tx: Tx, seriesId: string): Promise<repo.Scope> {
  const series = await repo.findSeries(tx, seriesId);
  if (!series) throw notFound("Saga no encontrada.");
  return seriesScope(series.id);
}

function resolveFields(current: TemplateField[], incoming: TemplateFieldInput[]): TemplateField[] {
  try {
    return resolveTemplate(current, incoming);
  } catch (err) {
    if (err instanceof InvalidTemplateError) throw new EntityError("invalid_template", err.message);
    throw err;
  }
}

const removedFields = (before: TemplateField[], after: TemplateField[]) =>
  before.filter((f) => !after.some((a) => a.key === f.key));

/**
 * Posición nueva de `id` entre los vecinos pedidos (misma regla que los libros de una saga, ADR 0005): sin contar
 * el que se mueve, beforeId tiene que ser el siguiente de afterId.
 */
function movedPosition(items: { id: string; position: string }[], id: string, target: MoveTarget): string {
  const rest = items.filter((item) => item.id !== id);
  const neighbor = (neighborId: string | null) => {
    if (!neighborId) return -1;
    const index = rest.findIndex((item) => item.id === neighborId.toLowerCase());
    if (index < 0) throw new EntityError("invalid_move", "Los vecinos deben ser otros elementos de la misma lista.");
    return index;
  };
  if (!target.afterId && !target.beforeId) throw new EntityError("invalid_move", "Indica afterId o beforeId.");
  const after = neighbor(target.afterId);
  const before = neighbor(target.beforeId);
  const next = after + 1;
  if (target.beforeId ? before !== next : next !== rest.length) {
    throw new EntityError("stale_move", "El orden cambió mientras movías. Recarga y vuelve a intentarlo.");
  }
  return generateKeyBetween(rest[after]?.position ?? null, rest[next]?.position ?? null);
}

function asDuplicate(err: unknown): never {
  if (isNameClash(err)) throw new EntityError("duplicate_name", "Ya hay otro elemento con ese nombre.");
  throw err;
}

/** `stable` lee sin que la estructura cambie entre una consulta y la siguiente. */
export function createGroupUseCases(as: As, stable: As) {
  /** Toda escritura de grupos y tipos va serializada: límites, repetidos y "queda al menos uno". */
  const write = <T>(userId: string, fn: (tx: Tx) => Promise<T>) =>
    as(userId, async (tx) => {
      await repo.lockStructure(tx, "exclusive");
      return fn(tx);
    }).catch(asDuplicate);

  async function groupOrThrow(tx: Tx, groupId: string) {
    const row = await repo.getGroup(tx, groupId);
    if (!row) throw groupNotFound();
    const groups = await loadGroups(tx, scopeOf(row));
    return { group: groups.find((g) => g.id === row.id)!, groups };
  }

  async function typeOrThrow(tx: Tx, typeId: string) {
    const row = await repo.getType(tx, typeId);
    if (!row) throw typeNotFound();
    const { group, groups } = await groupOrThrow(tx, row.group_id);
    return { type: row, group, groups };
  }

  const view = async (tx: Tx, groupId: string) => groupView((await groupOrThrow(tx, groupId)).group);

  async function createGroup(tx: Tx, scope: repo.Scope, name: string) {
    const groups = await loadGroups(tx, scope);
    if (groups.length >= MAX_GROUPS) throw limitError("groups");
    if (groups.some((g) => groupNameKey(g) === groupNameKey({ name, builtin: null }))) throw duplicate("grupo", name);
    const row = await repo.insertGroup(tx, scope, { name, builtin: null, fields: [], position: positionAfter(groups) });
    return groupView({ ...row, types: [] });
  }

  /** Fichas de `type`/grupo que pasan a la plantilla `template`: los valores siguen al campo de igual nombre. */
  async function relocate(
    tx: Tx, groups: Group[], entities: repo.EntityRow[], groupId: string, template: TemplateField[],
  ) {
    const names = await fieldNames(tx, groups, entities.flatMap((e) => Object.keys(e.extra)));
    // Sin esto se irían bloqueando por nombre, y un autoguardado que las menciona (por id) se interbloquearía.
    await repo.lockEntities(tx, entities.map((e) => e.id));
    for (const e of entities) {
      await repo.placeEntity(tx, e.id, {
        project_id: e.project_id, series_id: e.series_id, group_id: groupId, type_id: null,
        extra: relocateValues(e.extra, names, template),
      });
    }
  }

  return {
    listProjectGroups: (userId: string, projectId: string) =>
      stable(userId, async (tx) => (await loadGroups(tx, await projectStructureScope(tx, projectId))).map(groupView)),

    listSeriesGroups: (userId: string, seriesId: string) =>
      stable(userId, async (tx) => (await loadGroups(tx, await seriesStructureScope(tx, seriesId))).map(groupView)),

    createProjectGroup: (userId: string, projectId: string, name: string) =>
      write(userId, async (tx) => createGroup(tx, await projectStructureScope(tx, projectId), name)),

    createSeriesGroup: (userId: string, seriesId: string, name: string) =>
      write(userId, async (tx) => createGroup(tx, await seriesStructureScope(tx, seriesId), name)),

    /** Para la demo (sin ruta): el grupo "Lugares" que se traduce, como el de una ficha migrada. */
    createProjectPlacesGroup: (userId: string, projectId: string) =>
      write(userId, async (tx) =>
        groupView(await createPlacesGroup(tx, await projectStructureScope(tx, projectId)))),

    /** Copia grupos, tipos y campos de otro libro; nunca fichas. */
    copyProjectGroups: (userId: string, projectId: string, fromProjectId: string) =>
      write(userId, async (tx) => {
        const to = await projectStructureScope(tx, projectId);
        const from = await projectStructureScope(tx, fromProjectId);
        await copyGroups(tx, from, to, { enforceLimits: true });
        return (await loadGroups(tx, to)).map(groupView);
      }),

    getGroup: (userId: string, groupId: string) => stable(userId, (tx) => view(tx, groupId)),

    /** Para avisar antes de borrar: cuántas fichas hay en el grupo, en cada tipo y con texto en cada campo. */
    getGroupUsage: (userId: string, groupId: string) =>
      stable(userId, async (tx) => {
        const { group } = await groupOrThrow(tx, groupId);
        const entities = await repo.listEntities(tx, scopeOf(group), group.id);
        const keys = [...group.fields, ...group.types.flatMap((t) => t.fields)].map((f) => f.key);
        return {
          entities: entities.length,
          types: Object.fromEntries(
            group.types.map((t) => [t.id, entities.filter((e) => e.type_id === t.id).length])),
          fields: await repo.countValues(tx, scopeOf(group), keys),
        };
      }),

    updateGroup: (userId: string, groupId: string, input: UpdateTemplateInput) =>
      write(userId, async (tx) => {
        const { group, groups } = await groupOrThrow(tx, groupId);
        if (group.version !== input.baseVersion) throw conflict("El grupo", group.version);
        const { name } = input;
        if (name !== undefined && groups.some(
          (g) => g.id !== group.id && groupNameKey(g) === groupNameKey({ name, builtin: null }),
        )) throw duplicate("grupo", name);
        const fields = input.fields ? resolveFields(group.fields, input.fields) : group.fields;
        await repo.retireFields(tx, removedFields(group.fields, fields));
        await repo.updateGroup(tx, group.id, name ?? group.name, fields);
        return view(tx, group.id);
      }),

    moveGroup: (userId: string, groupId: string, target: MoveTarget) =>
      write(userId, async (tx) => {
        const { group, groups } = await groupOrThrow(tx, groupId);
        await repo.setGroupPosition(tx, group.id, movedPosition(groups, group.id, target));
        return (await loadGroups(tx, scopeOf(group))).map(groupView);
      }),

    /** Con fichas hay que decir a qué grupo van; quedan sin tipo. Siempre queda al menos un grupo. */
    deleteGroup: (userId: string, groupId: string, moveTo?: string) =>
      write(userId, async (tx) => {
        const { group, groups } = await groupOrThrow(tx, groupId);
        if (groups.length === 1) throw new EntityError("last_group", "Tiene que quedar al menos un grupo.");
        const entities = await repo.listEntities(tx, scopeOf(group), group.id);
        const target = moveTo === undefined ? undefined : groups.find((g) => g.id === moveTo.toLowerCase());
        if (moveTo !== undefined && !target) throw groupNotFound();
        if (target?.id === group.id) {
          throw new EntityError("invalid_input", "Elige otro grupo para las fichas.", [
            { field: "moveTo", message: "No puede ser el grupo que se borra." },
          ]);
        }
        if (entities.length > 0) {
          if (!target) {
            throw new EntityError("group_not_empty", "El grupo tiene fichas: elige a qué grupo moverlas.",
              { entityCount: entities.length });
          }
          await relocate(tx, groups, entities, target.id, target.fields);
        }
        await repo.retireFields(tx, [...group.fields, ...group.types.flatMap((t) => t.fields)]);
        await repo.deleteGroup(tx, group.id);
      }),

    createType: (userId: string, groupId: string, name: string) =>
      write(userId, async (tx) => {
        const { group } = await groupOrThrow(tx, groupId);
        if (group.types.length >= MAX_TYPES) throw limitError("types");
        if (group.types.some((t) => typeNameKey(t.name) === typeNameKey(name))) throw duplicate("tipo", name);
        return typeView(await repo.insertType(tx, {
          group_id: group.id, name, fields: [], position: positionAfter(group.types),
        }));
      }),

    updateType: (userId: string, typeId: string, input: UpdateTemplateInput) =>
      write(userId, async (tx) => {
        const { type, group } = await typeOrThrow(tx, typeId);
        if (type.version !== input.baseVersion) throw conflict("El tipo", type.version);
        const { name } = input;
        if (name !== undefined && group.types.some(
          (t) => t.id !== type.id && typeNameKey(t.name) === typeNameKey(name),
        )) throw duplicate("tipo", name);
        const fields = input.fields ? resolveFields(type.fields, input.fields) : type.fields;
        await repo.retireFields(tx, removedFields(type.fields, fields));
        return typeView(await repo.updateType(tx, type.id, name ?? type.name, fields));
      }),

    moveType: (userId: string, typeId: string, target: MoveTarget) =>
      write(userId, async (tx) => {
        const { type, group } = await typeOrThrow(tx, typeId);
        await repo.setTypePosition(tx, type.id, movedPosition(group.types, type.id, target));
        return view(tx, group.id);
      }),

    /** Sus fichas se quedan en el grupo, sin tipo y con sus valores. */
    deleteType: (userId: string, typeId: string) =>
      write(userId, async (tx) => {
        const { type, group, groups } = await typeOrThrow(tx, typeId);
        const entities = (await repo.listEntities(tx, scopeOf(group), group.id)).filter((e) => e.type_id === type.id);
        await relocate(tx, groups, entities, group.id, group.fields);
        await repo.retireFields(tx, type.fields);
        await repo.deleteType(tx, type.id);
      }),
  };
}
