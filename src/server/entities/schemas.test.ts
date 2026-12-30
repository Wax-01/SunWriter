import { describe, expect, it } from "vitest";
import {
  createEntitySchema, fieldNameKey, generateFieldKey, groupNameKey, InvalidExtraError, InvalidTemplateError,
  mergeExtra, relocateValues, resolveTemplate, updateEntitySchema, updateTemplateSchema, type TemplateField,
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

  it("el esquema limita etiqueta y tipo, y pide nombre o campos", () => {
    const field = { label: "x", type: "text" };
    const ok = (fields: unknown[]) => updateTemplateSchema.safeParse({ baseVersion: 1, fields }).success;
    expect(ok([field, { ...field, key: "f_aaaaaaaaaa", label: null }])).toBe(true);
    expect(updateTemplateSchema.safeParse({ baseVersion: 1 }).success).toBe(false);
    expect(ok([{ ...field, label: "   " }])).toBe(false);
    expect(ok([{ ...field, label: "x".repeat(101) }])).toBe(false);
    expect(ok([{ ...field, type: "number" }])).toBe(false);
  });
});

describe("campos por defecto y límite", () => {
  const age: TemplateField = { key: "f_cccccccccc", label: null, type: "text", builtin: "age" };

  it("un campo por defecto sigue sin etiqueta hasta que se renombra", () => {
    expect(resolveTemplate([age], [{ key: age.key, label: null, type: "long_text" }]))
      .toEqual([{ ...age, type: "long_text" }]);
    expect(resolveTemplate([age], [{ key: age.key, label: "Años", type: "text" }]))
      .toEqual([{ key: age.key, label: "Años", type: "text" }]);
    // Ni un campo nuevo ni uno propio pueden quedarse sin etiqueta.
    expect(() => resolveTemplate([age], [{ label: null, type: "text" }])).toThrow(InvalidTemplateError);
    expect(() => resolveTemplate(template, [{ key: fears, label: null, type: "text" }])).toThrow(InvalidTemplateError);
  });

  it("el nombre por defecto, en cualquiera de los dos idiomas, cuenta como igual", () => {
    for (const label of ["Edad", " age "]) {
      expect(() => resolveTemplate([age], [{ key: age.key, label: null, type: "text" }, { label, type: "text" }]))
        .toThrow(InvalidTemplateError);
      expect(fieldNameKey({ label })).toBe(fieldNameKey(age));
    }
    expect(groupNameKey({ name: "Personajes", builtin: null }))
      .toBe(groupNameKey({ name: null, builtin: "characters" }));
    expect(groupNameKey({ name: "Places", builtin: null })).toBe(groupNameKey({ name: null, builtin: "places" }));
  });

  it("pasa a minúsculas letra a letra, como la BD", () => {
    expect(groupNameKey({ name: "ΑΣ", builtin: null })).toBe(groupNameKey({ name: "ασ", builtin: null }));
    expect(groupNameKey({ name: "İ", builtin: null })).toBe(groupNameKey({ name: "i", builtin: null }));
  });

  it("una plantilla que ya pasa de 50 campos se puede conservar y reducir, pero no ampliar", () => {
    const big: TemplateField[] = Array.from({ length: 53 }, (_, i) => ({
      key: `f_${String(i).padStart(10, "0")}`, label: `c${i}`, type: "text",
    }));
    const same = big.map(({ key, label, type }) => ({ key, label, type }));
    expect(resolveTemplate(big, same)).toHaveLength(53);
    expect(resolveTemplate(big, same.slice(1))).toHaveLength(52);
    expect(() => resolveTemplate(big, [...same.slice(1), { label: "nuevo", type: "text" }])).toThrow(InvalidTemplateError);
    expect(() => resolveTemplate([], Array.from({ length: 51 }, (_, i) => ({ label: `n${i}`, type: "text" as const }))))
      .toThrow(InvalidTemplateError);
  });

  it("los repetidos que ya había se conservan mientras no se toquen", () => {
    const twins: TemplateField[] = [age, { key: "f_dddddddddd", label: "Edad", type: "text" }];
    const same = twins.map(({ key, label, type }) => ({ key, label, type }));
    expect(resolveTemplate(twins, same)).toEqual(twins);
    expect(() => resolveTemplate(twins, [...same, { label: "age", type: "text" }])).toThrow(InvalidTemplateError);
  });
});

describe("relocateValues", () => {
  const target: TemplateField[] = [
    { key: "f_1111111111", label: "Miedos", type: "text" },
    { key: "f_2222222222", label: null, type: "text", builtin: "age" },
  ];
  const names = new Map<string, { label: string | null; builtin?: string | null }>([
    [fears, { label: "miedos" }], ["f_3333333333", { label: "Age" }], [nick, { label: "Apodo" }],
  ]);

  it("el valor pasa al campo de igual nombre; lo que no encaja se queda con su key", () => {
    expect(relocateValues({ [fears]: "mar", f_3333333333: "30", [nick]: "Nico", f_4444444444: "?" }, names, target))
      .toEqual({ f_1111111111: "mar", f_2222222222: "30", [nick]: "Nico", f_4444444444: "?" });
  });

  it("si el campo de destino ya tiene texto, no se pisa", () => {
    const extra = { [fears]: "viejo", f_1111111111: "nuevo" };
    expect(relocateValues(extra, names, target)).toEqual(extra);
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
  const groupId = "00000000-0000-4000-8000-000000000000";

  it("recorta el nombre y admite ficha sin tipo", () => {
    expect(createEntitySchema.parse({ name: "  Ana ", groupId })).toEqual({ name: "Ana", groupId });
    expect(updateEntitySchema.parse({ baseVersion: 1, typeId: null })).toEqual({ baseVersion: 1, typeId: null });
  });

  it("rechaza campos sueltos, nombre vacío, límites y caracteres que la BD no admite", () => {
    const bad = [
      { name: "Ana", groupId, age: "3" },
      { name: "Ana", groupId, kind: "character" },
      { name: "Ana" },
      { name: "Ana", groupId: "x" },
      { name: "   ", groupId },
      { name: "x".repeat(201), groupId },
      { name: "x\u0000", groupId },
      { name: "x", groupId, extra: { a: 3 } },
    ];
    for (const body of bad) expect(createEntitySchema.safeParse(body).success).toBe(false);
  });

  it("el PATCH necesita algún campo además de baseVersion (extra vacío no cuenta)", () => {
    for (const body of [{ baseVersion: 1 }, { baseVersion: 1, extra: {} }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(false);
    }
    for (const body of [{ baseVersion: 1, groupId }, { baseVersion: 1, extra: { f_aaaaaaaaaa: null } }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(true);
    }
  });

  it("las keys de extra deben tener el formato de las generadas, también __proto__", () => {
    // JSON.parse, como la API: un literal { __proto__: … } no crearía la propiedad.
    for (const key of ["__proto__", "constructor", "nope", "f_corta", "f_AAAAAAAAAA"]) {
      const extra = JSON.parse(`{ "${key}": "x" }`);
      expect(createEntitySchema.safeParse({ name: "x", groupId, extra }).success, key).toBe(false);
      expect(updateEntitySchema.safeParse({ baseVersion: 1, extra }).success, key).toBe(false);
    }
    const parsed = createEntitySchema.parse({ name: "x", groupId });
    expect(parsed).not.toHaveProperty("extra");
  });

  it("el PATCH exige baseVersion, no admite campos sueltos y no deja borrar el nombre", () => {
    for (const body of [{ name: "x" }, { baseVersion: 1, age: "1" }, { baseVersion: 1, name: null }]) {
      expect(updateEntitySchema.safeParse(body).success).toBe(false);
    }
  });
});
