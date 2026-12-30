// Cómo se llaman y qué campos tienen los grupos, los tipos y las fichas. Sin navegador.
import type { Entity, EntityType, FieldBuiltin, Group, GroupBuiltin, TemplateField } from "./client";

/** Los textos de lo que viene por defecto y aún no se ha renombrado, en el idioma activo. */
export type BuiltinNames = {
  builtinGroups: Record<GroupBuiltin, string>;
  fields: Record<FieldBuiltin, string>;
};

export const groupName = (group: Pick<Group, "name" | "builtin">, names: BuiltinNames) =>
  group.name ?? names.builtinGroups[group.builtin!];

/** null: un campo del que no se sabe el nombre. */
export const fieldName = (field: { label: string | null; builtin?: FieldBuiltin | null }, names: BuiltinNames) =>
  field.label ?? (field.builtin ? names.fields[field.builtin] : null);

export const typeOf = (group: Group | undefined, typeId: string | null): EntityType | undefined =>
  group?.types.find((t) => t.id === typeId);

/** La plantilla de una ficha: los campos del grupo más los de su tipo. */
export const templateOf = (group: Group, typeId: string | null): TemplateField[] =>
  [...group.fields, ...(typeOf(group, typeId)?.fields ?? [])];

/** «Personajes · Protagonista», o solo el grupo si no tiene tipo. "" si el grupo no se conoce. */
export function cardKind(entity: Pick<Entity, "group_id" | "type_id">, groups: readonly Group[], names: BuiltinNames): string {
  const group = groups.find((g) => g.id === entity.group_id);
  if (!group) return "";
  return [groupName(group, names), typeOf(group, entity.type_id)?.name].filter(Boolean).join(" · ");
}

/** Los nombres de los campos, uno por línea: se pegan tal cual en «Pegar varios campos». */
export const templateText = (
  fields: readonly { label: string | null; builtin?: FieldBuiltin | null }[], names: BuiltinNames,
): string => fields.map((field) => fieldName(field, names)?.trim()).filter(Boolean).join("\n");
