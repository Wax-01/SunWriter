// Las funciones de la lista que se reordena en el segundo momento. El orden es solo de la vista: no se guarda.
export const featureIds = ["reorder", "cards", "appears", "outline"] as const;
export type FeatureId = (typeof featureIds)[number];

/** La lista con `active` puesto donde está `over`. Sin destino o con uno desconocido, la misma lista. */
export function reorder<T>(items: readonly T[], active: unknown, over: unknown): readonly T[] {
  const from = items.indexOf(active as T);
  const to = items.indexOf(over as T);
  if (from < 0 || to < 0 || from === to) return items;
  const next = items.filter((_, i) => i !== from);
  next.splice(to, 0, items[from]);
  return next;
}
