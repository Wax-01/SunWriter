// Las fichas de un capítulo, repartidas por grupo para enseñarlas. Sin navegador.
import type { OutlineEntity, OutlineGroup } from "./types";

export type CardSection = { group: OutlineGroup; entities: OutlineEntity[] };

/**
 * Los grupos en su orden, cada uno con las fichas de `ids` en el orden de `entities` (por nombre). Sin grupos vacíos;
 * un id que no está en `entities` no se enseña.
 */
export function cardsByGroup(
  ids: readonly string[], entities: readonly OutlineEntity[], groups: readonly OutlineGroup[],
): CardSection[] {
  const wanted = new Set(ids);
  return groups
    .map((group) => ({ group, entities: entities.filter((e) => e.groupId === group.id && wanted.has(e.id)) }))
    .filter((section) => section.entities.length > 0);
}
