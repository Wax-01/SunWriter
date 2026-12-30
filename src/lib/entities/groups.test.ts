import { describe, expect, it } from "vitest";
import type { Entity, Group } from "./client";
import { cardKind, fieldName, groupName, templateOf, templateText } from "./groups";

const names = {
  builtinGroups: { characters: "Personajes", places: "Lugares" },
  fields: { age: "Edad", appearance: "Apariencia", personality: "Personalidad", origin: "Origen", description: "Descripción" },
};
const group: Group = {
  id: "g", project_id: "p", series_id: null, name: null, builtin: "characters", version: 1,
  fields: [{ key: "f_edad", label: null, builtin: "age", type: "text" }],
  types: [{ id: "t", group_id: "g", name: "Protagonista", version: 1, fields: [{ key: "f_arco", label: "Arco", type: "long_text" }] }],
};
const card = (type_id: string | null): Pick<Entity, "group_id" | "type_id"> => ({ group_id: "g", type_id });

describe("grupos y tipos", () => {
  it("lo que viene por defecto se traduce hasta renombrarlo", () => {
    expect(groupName(group, names)).toBe("Personajes");
    expect(groupName({ name: "Gente", builtin: null }, names)).toBe("Gente");
    expect(fieldName(group.fields[0], names)).toBe("Edad");
    expect(fieldName({ label: null }, names)).toBeNull();
  });

  it("la plantilla de una ficha suma los campos del grupo y los de su tipo", () => {
    expect(templateOf(group, "t").map((f) => f.key)).toEqual(["f_edad", "f_arco"]);
    expect(templateOf(group, null).map((f) => f.key)).toEqual(["f_edad"]);
    expect(templateOf(group, "borrado").map((f) => f.key)).toEqual(["f_edad"]);
  });

  it("dice el grupo y, si tiene, el tipo", () => {
    expect(cardKind(card("t"), [group], names)).toBe("Personajes · Protagonista");
    expect(cardKind(card(null), [group], names)).toBe("Personajes");
    expect(cardKind(card(null), [], names)).toBe("");
  });

  it("copia como texto un nombre de campo por línea", () => {
    expect(templateText([...group.fields, { label: " Arco " }, { label: "" }, { label: null }], names)).toBe("Edad\nArco");
  });
});
