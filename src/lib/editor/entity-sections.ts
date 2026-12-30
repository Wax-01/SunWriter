// Las secciones del panel de fichas y de la biblioteca: una por grupo, en su orden, con las fichas por nombre (ADR 0016).
import type { Entity, Group } from "@/lib/entities/client";

export function entitySections(
  entities: readonly Entity[], groups: readonly Group[], locale: string,
): { group: Group; entities: Entity[] }[] {
  // `base`: ni las tildes ni las mayúsculas cambian el orden. A igual nombre, por id: el orden no baila.
  const names = new Intl.Collator(locale, { sensitivity: "base" });
  const sorted = [...entities].sort((a, b) => names.compare(a.name, b.name) || a.id.localeCompare(b.id));
  return groups.map((group) => ({ group, entities: sorted.filter((e) => e.group_id === group.id) }));
}
