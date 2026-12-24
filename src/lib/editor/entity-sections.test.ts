import { describe, expect, it } from "vitest";
import type { Entity, EntityKind } from "@/lib/entities/client";
import { entitySections } from "./entity-sections";

const entity = (name: string, kind: EntityKind = "character", source: Entity["source"] = "project"): Entity => ({
  id: name, name, kind, source, project_id: source === "project" ? "libro" : null,
  series_id: source === "series" ? "saga" : null, extra: {}, version: 1,
});
const names = (list: Entity[]) => list.map((e) => e.name);

describe("secciones del panel de fichas", () => {
  it("separa personajes y lugares", () => {
    const { character, place } = entitySections([entity("Puerto", "place"), entity("Ana")], "es");
    expect(names(character)).toEqual(["Ana"]);
    expect(names(place)).toEqual(["Puerto"]);
  });

  it("ordena por nombre sin que cuenten tildes ni mayúsculas", () => {
    const list = ["Zoe", "bruno", "Álvaro", "ana", "Ñandú", "Nora", "Óscar"].map((n) => entity(n));
    expect(names(entitySections(list, "es").character)).toEqual(["Álvaro", "ana", "bruno", "Nora", "Ñandú", "Óscar", "Zoe"]);
  });

  it("mezcla las del libro con las de la saga", () => {
    const list = [entity("Carla"), entity("Bruno", "character", "series"), entity("Ana")];
    expect(names(entitySections(list, "es").character)).toEqual(["Ana", "Bruno", "Carla"]);
  });

  it("sin fichas de un tipo, su sección queda vacía", () => {
    expect(entitySections([], "en")).toEqual({ character: [], place: [] });
    expect(entitySections([entity("Ana")], "en").place).toEqual([]);
  });

  it("no cambia la lista recibida", () => {
    const list = [entity("B"), entity("A")];
    entitySections(list, "es");
    expect(names(list)).toEqual(["B", "A"]);
  });
});
