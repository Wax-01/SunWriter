// Vecinos para mover un capítulo o una escena: la API pide entre quiénes queda (`afterId`, `beforeId`),
// tomados del orden que se ve en pantalla.
import type { Neighbors } from "@/lib/manuscript/client";

/**
 * Vecinos para dejar `id` en la posición `toIndex` de la lista resultante. null si no hay nada que mover:
 * la lista tiene un solo elemento, el elemento no está, o ya está en esa posición.
 */
export function neighborsForMove(ids: readonly string[], id: string, toIndex: number): Neighbors | null {
  const from = ids.indexOf(id);
  if (from === -1) return null;
  const to = Math.min(Math.max(toIndex, 0), ids.length - 1);
  if (to === from) return null;
  const rest = ids.filter((other) => other !== id);
  return { afterId: rest[to - 1] ?? null, beforeId: rest[to] ?? null };
}

/** Los ids con `id` movido a `toIndex` (para mostrar el orden nuevo mientras responde el servidor). */
export function moveTo<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
