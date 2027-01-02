import { describe, expect, it } from "vitest";
import { chapterPlanSchema, columnsSchema, synopsisSchema } from "./schemas";

const parsers = {
  fecha: (v: string) => chapterPlanSchema.safeParse({ baseVersion: 1, storyDate: v }),
  descripción: (v: string) => chapterPlanSchema.safeParse({ baseVersion: 1, description: v }),
  valor: (v: string) => chapterPlanSchema.safeParse({ baseVersion: 1, values: { c_a: v } }),
  sinopsis: (v: string) => synopsisSchema.safeParse({ baseVersion: 1, synopsis: v }),
  columna: (v: string) => columnsSchema.safeParse({ baseVersion: 1, columns: [{ label: v, type: "text" }] }),
};

describe("esquemas de la escaleta", () => {
  it.each(Object.entries(parsers))("%s: rechaza el carácter nulo y el UTF-16 mal formado", (_name, parse) => {
    for (const bad of ["a\u0000b", "a\ud800", "\udc00a"]) expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
    expect(parse("Año 😀").success).toBe(true);
  });

  it("baseVersion no pasa del tope de un integer", () => {
    const schemas = [
      [columnsSchema, { columns: [] }], [chapterPlanSchema, { storyDate: "" }], [synopsisSchema, { synopsis: "" }],
    ] as const;
    for (const [schema, body] of schemas) {
      expect(schema.safeParse({ ...body, baseVersion: 2_147_483_647 }).success).toBe(true);
      expect(schema.safeParse({ ...body, baseVersion: 2_147_483_648 }).success).toBe(false);
    }
  });
});
