import { describe, expect, it } from "vitest";
import {
  createEntitySchema, generateFieldKey, InvalidExtraError, InvalidTemplateError, mergeExtra, resolveTemplate,
  saveTemplateSchema, updateEntitySchema, type TemplateField,
} from "./schemas";

const template: TemplateField[] = [
  { key: "f_aaaaaaaaaa", label: "Miedos", type: "long_text" },
  { key: "f_bbbbbbbbbb", label: "Apodo", type: "text" },
];
const [fears, nick] = template.map((f) => f.key);

describe("keys de la plantilla", () => {
  it("tienen el formato f_ + 10 caracteres y no se repiten", () => {
    const keys = Array.from({ length: 200 }, generateFieldKey);
    for (const k of keys) expect(k).toMatch(/^f_[a-z0-9]{10}$/);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("conserva las keys existentes (aunque cambien etiqueta, tipo u orden) y genera las nuevas", () => {
    const result = resolveTemplate(template, [
      { key: nick, label: "Sobrenombre", type: "long_text" },
      { label: "Arma", type: "text" },
      { key: fears, label: "Miedos", type: "long_text" },
    ]);
    expect(result.map((f) => f.key)).toEqual([nick, expect.stringMatching(/^f_[a-z0-9]{10}$/), fears]);
    expect(result[0]).toEqual({ key: nick, label: "Sobrenombre", type: "long_text" });
  });

  it("rechaza keys inexistentes y duplicados de key o etiqueta (sin mirar mayúsculas)", () => {
    const bad = [
      [{ key: "f_zzzzzzzzzz", label: "X", type: "text" as const }],
      [{ key: nick, label: "A", type: "text" as const }, { key: nick, label: "B", type: "text" as const }],
      [{ label: "Árbol", type: "text" as const }, { label: "árbol", type: "text" as const }],
    ];
    for (const fields of bad) expect(() => resolveTemplate(template, fields)).toThrow(InvalidTemplateError);
  });

  it("el esquema limita cantidad, etiqueta y tipo", () => {
    const field = { label: "x", type: "text" };
    const ok = (fields: unknown[]) => saveTemplateSchema.safeParse({ baseVersion: 0, fields }).success;
    expect(ok(Array.from({ length: 50 }, () => field))).toBe(true);
    expect(ok(Array.from({ length: 51 }, () => field))).toBe(false);
    expect(ok([{ ...field, label: "   " }])).toBe(false);
    expect(ok([{ ...field, label: "x".repeat(101) }])).toBe(false);
    expect(ok([{ ...field, type: "number" }])).toBe(false);
  });
});

describe("mergeExtra", () => {
  const current = { [fears]: "la oscuridad", f_huerfana00: "valor viejo" };

  it("fusiona por key y no toca lo que no viene (huérfanos incluidos)", () => {
    expect(mergeExtra(current, { [nick]: "Nico" }, template)).toEqual({ ...current, [nick]: "Nico" });
  });

  it("null, vacío o solo espacios eliminan la key, también una huérfana", () => {
    expect(mergeExtra(current, { [fears]: "  ", f_huerfana00: null }, template)).toEqual({});
    expect(mergeExtra({}, { [nick]: null }, template)).toEqual({});
  });

  it("rechaza keys desconocidas, dar valor a una huérfana y valores demasiado largos", () => {
    for (const patch of [
      { otra: "x" }, { otra: null }, { constructor: "x" }, { f_huerfana00: "nuevo" }, { [nick]: "x".repeat(10_001) },
    ] as Record<string, string | null>[]) {
      expect(() => mergeExtra(current, patch, template)).toThrow(InvalidExtraError);
    }
    expect(mergeExtra({}, { [nick]: "x".repeat(10_000) }, template)[nick]).toHaveLength(10_000);
  });
});

describe("esquemas de fichas", () => {
  it("normaliza vacíos a null y recorta el nombre", () => {
    const parsed = createEntitySchema.parse({ kind: "character", name: "  Ana ", age: "  ", origin: "" });
    expect(parsed).toEqual({ kind: "character", name: "Ana", age: null, origin: null });
    expect(updateEntitySchema.parse({ baseVersion: 1, age: null })).toEqual({ baseVersion: 1, age: null });
  });

  it("rechaza campos ajenos al tipo, nombre vacío, límites y caracteres que la BD no admite", () => {
    const bad = [
      { kind: "character", name: "Ana", description: "x" },
      { kind: "place", name: "Puerto", age: "300" },
      { kind: "place", name: "   " },
      { kind: "monster", name: "x" },
      { kind: "character", name: "x".repeat(201) },
      { kind: "character", name: "x", age: "x".repeat(101) },
      { kind: "place", name: "x", description: "x".repeat(10_001) },
      { kind: "place", name: "x\u0000" },
      { kind: "place", name: "x", extra: { a: 3 } },
    ];
    for (const body of bad) expect(createEntitySchema.safeParse(body).success).toBe(false);
  });

  it("el PATCH necesita algún campo además de baseVersion (extra vacío no cuenta)", () => {
    for (const body of [{ baseVersion: 1 }, { baseVersion: 1, extra: {} }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(false);
    }
    for (const body of [{ baseVersion: 1, age: null }, { baseVersion: 1, extra: { f_aaaaaaaaaa: null } }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(true);
    }
  });

  it("las keys de extra deben tener el formato de las generadas, también __proto__", () => {
    // JSON.parse, como la API: un literal { __proto__: … } no crearía la propiedad.
    for (const key of ["__proto__", "constructor", "nope", "f_corta", "f_AAAAAAAAAA"]) {
      const extra = JSON.parse(`{ "${key}": "x" }`);
      expect(createEntitySchema.safeParse({ kind: "place", name: "x", extra }).success, key).toBe(false);
      expect(updateEntitySchema.safeParse({ baseVersion: 1, extra }).success, key).toBe(false);
    }
    const parsed = createEntitySchema.parse({ kind: "place", name: "x" });
    expect(parsed).not.toHaveProperty("extra");
  });

  it("el PATCH exige baseVersion, no admite kind y no deja borrar el nombre", () => {
    for (const body of [{ name: "x" }, { baseVersion: 1, kind: "place" }, { baseVersion: 1, name: null }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(false);
    }
  });
});
