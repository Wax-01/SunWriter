// Los títulos de la estructura que no están guardados: los que van de camino y los que fallaron.
import type { Outline } from "@/lib/manuscript/client";

/** Un título escrito que el servidor aún no confirmó; `turn` distingue dos seguidos de la misma fila. */
export type PendingTitle = { kind: "chapter" | "scene"; title: string; turn: number };
export type PendingTitles = ReadonlyMap<string, PendingTitle>;

export const NO_PENDING_TITLES: PendingTitles = new Map();

export const withPending = (pending: PendingTitles, id: string, entry: PendingTitle): PendingTitles =>
  new Map(pending).set(id, entry);

/** El envío `turn` terminó. Si hay uno posterior de la misma fila, sigue a la vista el suyo (mismo objeto). */
export function settled(pending: PendingTitles, id: string, turn: number): PendingTitles {
  if (pending.get(id)?.turn !== turn) return pending;
  const next = new Map(pending);
  next.delete(id);
  return next;
}

/**
 * La estructura con los títulos en camino puestos encima. No se escriben en ella: así una recarga no los pisa, y si
 * el guardado falla vuelve a verse el confirmado sin deshacer nada.
 */
export function withTitles(outline: Outline, pending: PendingTitles): Outline {
  if (pending.size === 0) return outline;
  const titled = <T extends { id: string; title: string }>(item: T): T => {
    const entry = pending.get(item.id);
    return entry ? { ...item, title: entry.title } : item;
  };
  return { ...outline, chapters: outline.chapters.map((c) => ({ ...titled(c), scenes: c.scenes.map(titled) })) };
}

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
