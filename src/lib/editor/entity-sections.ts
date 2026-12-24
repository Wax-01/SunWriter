// Las dos secciones del panel de fichas: las del libro y las de su saga, juntas, por tipo y por nombre (ADR 0016).
import type { Entity, EntityKind } from "@/lib/entities/client";

export function entitySections(entities: readonly Entity[], locale: string): Record<EntityKind, Entity[]> {
  // `base`: ni las tildes ni las mayúsculas cambian el orden. A igual nombre, por id: el orden no baila.
  const names = new Intl.Collator(locale, { sensitivity: "base" });
  const sorted = [...entities].sort((a, b) => names.compare(a.name, b.name) || a.id.localeCompare(b.id));
  return {
    character: sorted.filter((e) => e.kind === "character"),
    place: sorted.filter((e) => e.kind === "place"),
  };
}
