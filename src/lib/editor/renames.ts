// Títulos que no se pudieron guardar, uno por capítulo o escena: que falle uno no borra lo escrito en otro.
export type FailedRename = { kind: "chapter" | "scene"; id: string; title: string; message: string };
export type FailedRenames = ReadonlyMap<string, FailedRename>;

export const NO_FAILED_RENAMES: FailedRenames = new Map();

/** Anota un fallo. Si ya había uno de la misma fila, manda el último título escrito. */
export const withFailure = (failures: FailedRenames, failure: FailedRename): FailedRenames =>
  new Map(failures).set(failure.id, failure);

/** Quita el fallo de `id` (se guardó o se descartó). Devuelve el mismo objeto si no había nada que quitar. */
export function withoutFailure(failures: FailedRenames, id: string): FailedRenames {
  if (!failures.has(id)) return failures;
  const next = new Map(failures);
  next.delete(id);
  return next;
}
