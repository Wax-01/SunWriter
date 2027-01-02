import { describe, expect, it } from "vitest";
import { cardsByGroup } from "./cards";

const groups = [
  { id: "g1", name: null, builtin: "characters" as const },
  { id: "g2", name: "Objetos", builtin: null },
  { id: "g3", name: "Vacío", builtin: null },
];
const card = (id: string, groupId: string) => ({ id, groupId, typeId: null, name: id });
const entities = [card("ana", "g1"), card("espada", "g2"), card("zoe", "g1")];

describe("cardsByGroup", () => {
  it("respeta el orden de grupos y fichas, sin grupos vacíos ni ids desconocidos", () => {
    const sections = cardsByGroup(["zoe", "espada", "borrada", "ana"], entities, groups);
    expect(sections.map((s) => [s.group.id, s.entities.map((e) => e.id)])).toEqual([
      ["g1", ["ana", "zoe"]], ["g2", ["espada"]],
    ]);
    expect(cardsByGroup([], entities, groups)).toEqual([]);
  });
});
