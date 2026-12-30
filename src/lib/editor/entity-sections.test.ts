import { describe, expect, it } from "vitest";
import type { Entity, Group } from "@/lib/entities/client";
import { entitySections } from "./entity-sections";

const group = (id: string): Group => ({
  id, project_id: "libro", series_id: null, name: id, builtin: null, fields: [], version: 1, types: [],
});
const groups = [group("personajes"), group("naves"), group("vacío")];
const entity = (name: string, groupId = "personajes"): Entity => ({
  id: name, name, group_id: groupId, type_id: null, project_id: "libro", series_id: null, extra: {}, surplus: [], version: 1,
});
const names = (list: Entity[]) => list.map((e) => e.name);
const sections = (list: Entity[]) => entitySections(list, groups, "es");

describe("secciones del panel de fichas", () => {
  it("una por grupo, en el orden de los grupos, también las vacías", () => {
    const result = sections([entity("Aurora", "naves"), entity("Ana")]);
    expect(result.map((s) => [s.group.id, names(s.entities)])).toEqual([
      ["personajes", ["Ana"]], ["naves", ["Aurora"]], ["vacío", []],
    ]);
  });

  it("ordena por nombre sin que cuenten tildes ni mayúsculas", () => {
    const list = ["Zoe", "bruno", "Álvaro", "ana", "Ñandú", "Nora", "Óscar"].map((n) => entity(n));
    expect(names(sections(list)[0].entities)).toEqual(["Álvaro", "ana", "bruno", "Nora", "Ñandú", "Óscar", "Zoe"]);
  });

  it("no cambia la lista recibida", () => {
    const list = [entity("B"), entity("A")];
    sections(list);
    expect(names(list)).toEqual(["B", "A"]);
  });
});
