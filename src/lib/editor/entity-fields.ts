// Qué se enseña de una ficha en el panel: solo los campos con contenido. Los valores de campos que ya no están en
// la plantilla no se muestran (siguen guardados).
import type { Entity, EntityKind, TemplateField } from "@/lib/entities/client";

export type BasicField = "age" | "appearance" | "personality" | "origin" | "description";

/** Los campos básicos de cada tipo, en el orden en que se muestran. */
export const BASIC_FIELDS: Record<EntityKind, readonly BasicField[]> = {
  character: ["age", "appearance", "personality", "origin"],
  place: ["description"],
};

export type VisibleField = { key: string; label: string; value: string };

export function visibleFields(
  entity: Entity,
  template: readonly TemplateField[],
  labels: Record<BasicField, string>,
): VisibleField[] {
  const basic = BASIC_FIELDS[entity.kind].map((key) => ({ key, label: labels[key], value: entity[key] ?? "" }));
  const extra = template.map(({ key, label }) => ({ key, label, value: entity.extra[key] ?? "" }));
  return [...basic, ...extra].filter((field) => field.value.trim() !== "");
}
