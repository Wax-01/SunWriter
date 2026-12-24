import { describe, expect, it } from "vitest";
import type { Entity, TemplateField } from "@/lib/entities/client";
import { visibleFields } from "./entity-fields";

const labels = { age: "Edad", appearance: "Apariencia", personality: "Personalidad", origin: "Origen", description: "Descripción" };
const template: TemplateField[] = [
  { key: "f_aaaaaaaaaa", label: "Oficio", type: "text" },
  { key: "f_bbbbbbbbbb", label: "Miedos", type: "long_text" },
];
const character: Entity = {
  id: "a", name: "Ana", kind: "character", project_id: "p", series_id: null, version: 1,
  age: "30", appearance: null, personality: "  ", origin: "Costa",
  // `f_zzzzzzzzzz` es de un campo que ya no está en la plantilla.
  extra: { f_aaaaaaaaaa: "Cartógrafa", f_zzzzzzzzzz: "huérfano" },
};

describe("campos de la ficha", () => {
  it("básicos y de plantilla con contenido, sin vacíos ni huérfanos", () => {
    expect(visibleFields(character, template, labels).map((f) => [f.label, f.value])).toEqual([
      ["Edad", "30"], ["Origen", "Costa"], ["Oficio", "Cartógrafa"],
    ]);
  });

  it("un lugar usa su descripción", () => {
    const place: Entity = { id: "l", name: "Puerto", kind: "place", project_id: "p", series_id: null, version: 1, description: "Niebla", extra: {} };
    expect(visibleFields(place, [], labels)).toEqual([{ key: "description", label: "Descripción", value: "Niebla" }]);
  });

  it("sin nada que enseñar, lista vacía", () => {
    expect(visibleFields({ ...character, age: null, origin: null, extra: {} }, template, labels)).toEqual([]);
  });
});
