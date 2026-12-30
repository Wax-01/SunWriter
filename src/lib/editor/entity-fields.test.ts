import { describe, expect, it } from "vitest";
import type { Entity, TemplateField } from "@/lib/entities/client";
import { visibleFields } from "./entity-fields";

const names = {
  builtinGroups: { characters: "Personajes", places: "Lugares" },
  fields: { age: "Edad", appearance: "Apariencia", personality: "Personalidad", origin: "Origen", description: "Descripción" },
};
const template: TemplateField[] = [
  { key: "f_edad", label: null, builtin: "age", type: "text" },
  { key: "f_origen", label: "Cuna", builtin: "origin", type: "text" },
  { key: "f_oficio", label: "Oficio", type: "text" },
  { key: "f_miedos", label: "Miedos", type: "long_text" },
];
const entity: Entity = {
  id: "a", name: "Ana", group_id: "g", type_id: null, project_id: "p", series_id: null, version: 1, surplus: [],
  // `f_viejo` es de un campo que la ficha ya no tiene.
  extra: { f_edad: "30", f_origen: "Costa", f_miedos: "  ", f_oficio: "Cartógrafa", f_viejo: "huérfano" },
};

describe("campos de la ficha", () => {
  it("los de la plantilla con contenido, en su orden, sin vacíos ni sobrantes", () => {
    expect(visibleFields(entity, template, names).map((f) => [f.label, f.value])).toEqual([
      ["Edad", "30"], ["Cuna", "Costa"], ["Oficio", "Cartógrafa"],
    ]);
  });

  it("sin plantilla no hay nada que enseñar", () => {
    expect(visibleFields(entity, [], names)).toEqual([]);
  });
});
