// Qué se enseña de una ficha en el panel: solo los campos con contenido. Los valores de campos que la ficha ya no
// tiene no se muestran (siguen guardados).
import type { Entity, TemplateField } from "@/lib/entities/client";
import { fieldName, type BuiltinNames } from "../entities/groups";

export type VisibleField = { key: string; label: string; value: string };

export function visibleFields(entity: Entity, template: readonly TemplateField[], names: BuiltinNames): VisibleField[] {
  return template
    .map((field) => ({ key: field.key, label: fieldName(field, names) ?? "", value: entity.extra[field.key] ?? "" }))
    .filter((field) => field.value.trim() !== "");
}
