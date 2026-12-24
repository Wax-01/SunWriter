// Qué dice cada aparición sobre cómo se encontró la ficha.
import type { FoundBy } from "@/lib/entities/client";
import type { Dictionary } from "./dictionaries/es";

export function foundByLabel(foundBy: FoundBy[], dict: Dictionary["entities"]) {
  if (foundBy.length > 1) return dict.foundByBoth;
  return foundBy[0] === "mention" ? dict.foundByMention : dict.foundByText;
}
