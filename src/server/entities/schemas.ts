// Validación de fichas, grupos y tipos: esquemas zod y las reglas puras de plantillas y valores.
import { randomInt } from "node:crypto";
import { z } from "zod";

export const GROUP_BUILTINS = ["characters", "places"] as const;
export type GroupBuiltin = (typeof GROUP_BUILTINS)[number];
export type FieldBuiltin = "age" | "appearance" | "personality" | "origin" | "description";

export const MAX_GROUPS = 20;
export const MAX_TYPES = 20;
export const MAX_TEMPLATE_FIELDS = 50;
export const MAX_EXTRA_VALUE = 10_000;
/** Tope de la columna integer de Postgres: un número mayor sería un error 500, no un 400. */
const MAX_VERSION = 2_147_483_647;

// Postgres no admite el carácter nulo ni (en jsonb) medias parejas UTF-16: mejor un 400 que un 500.
const text = z.string().refine((s) => s.isWellFormed() && !s.includes("\u0000"), "Contiene caracteres no válidos.");

const name = text.trim().min(1, "El nombre es obligatorio").max(200);
const shortName = text.trim().min(1, "El nombre es obligatorio").max(100);
const version = z.number().int().positive().max(MAX_VERSION);
const id = z.uuid();

/**
 * Valores de la ficha por key. Aquí se comprueba el formato de la key (el de generateFieldKey); que exista en la
 * plantilla y la longitud del valor, en mergeExtra. z.record descarta "__proto__" sin validarlo, así que hay que
 * mirarlo antes, en el objeto recibido.
 */
const extra = z
  .unknown()
  .refine((v) => typeof v !== "object" || v === null || !Object.hasOwn(v, "__proto__"), "Key no válida.")
  .pipe(z.record(z.string().regex(/^f_[a-z0-9]{10}$/), text.nullable()))
  .optional();

// --- Fichas ---------------------------------------------------------------------------------

export const createEntitySchema = z.strictObject({ name, groupId: id, typeId: id.nullable().optional(), extra });
export type CreateEntityInput = z.infer<typeof createEntitySchema>;

export const updateEntitySchema = z
  .strictObject({
    baseVersion: version,
    name: name.optional(),
    groupId: id.optional(),
    typeId: id.nullable().optional(), // null = sin tipo
    extra,
  })
  // Un PATCH sin nada que cambiar subiría la versión y haría chocar a quien esté editando.
  .refine(
    (patch) =>
      patch.name !== undefined || patch.groupId !== undefined || patch.typeId !== undefined ||
      Object.keys(patch.extra ?? {}).length > 0,
    "Indica al menos un campo además de baseVersion",
  );
export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;

// --- Grupos y tipos -------------------------------------------------------------------------

const templateFieldInput = z.strictObject({
  key: z.string().optional(),
  /** null: un campo por defecto que sigue sin renombrar. */
  label: shortName.nullable(),
  type: z.enum(["text", "long_text"]),
});
export type TemplateFieldInput = z.infer<typeof templateFieldInput>;
export type TemplateField = {
  key: string; label: string | null; type: "text" | "long_text"; builtin?: FieldBuiltin;
};

// El límite de verdad es MAX_TEMPLATE_FIELDS y lo aplica resolveTemplate: una plantilla que ya lo pasa (tras unir
// grupos) se puede guardar para reducirla.
const fields = z.array(templateFieldInput).max(500);

export const createGroupSchema = z.strictObject({ name: shortName });
export const createTypeSchema = z.strictObject({ name: shortName });

/** Cambio de nombre y/o de la plantilla (que se reemplaza entera). Vale para grupos y tipos. */
export const updateTemplateSchema = z
  .strictObject({ baseVersion: version, name: shortName.optional(), fields: fields.optional() })
  .refine((patch) => patch.name !== undefined || patch.fields !== undefined, "Indica name o fields.");
export type UpdateTemplateInput = z.infer<typeof updateTemplateSchema>;

export const moveSchema = z.strictObject({
  afterId: id.nullable().default(null),
  beforeId: id.nullable().default(null),
});
export const copyGroupsSchema = z.strictObject({ fromProjectId: id });

// --- Reglas puras ---------------------------------------------------------------------------

export class InvalidTemplateError extends Error {}
export class InvalidExtraError extends Error {}

const KEY_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Key aleatoria, no derivada de la etiqueta: renombrar un campo no la cambia. */
export function generateFieldKey(): string {
  return "f_" + Array.from({ length: 10 }, () => KEY_ALPHABET[randomInt(KEY_ALPHABET.length)]).join("");
}

// Los nombres con que la interfaz muestra lo que no se ha renombrado, en los dos idiomas.
const GROUP_TRANSLATIONS = new Map<string, GroupBuiltin>([
  ["personajes", "characters"], ["characters", "characters"], ["lugares", "places"], ["places", "places"],
]);
const FIELD_TRANSLATIONS = new Map<string, FieldBuiltin>([
  ["edad", "age"], ["age", "age"], ["apariencia", "appearance"], ["appearance", "appearance"],
  ["personalidad", "personality"], ["personality", "personality"], ["origen", "origin"], ["origin", "origin"],
  ["descripción", "description"], ["description", "description"],
]);

// Letra a letra, como lower() de la BD: toLowerCase() de la cadena entera cambia, por ejemplo, la sigma final,
// y pasa "İ" a dos caracteres donde la BD deja una "i".
const lower = (value: string) =>
  Array.from(value.trim(), (c) => (c === "İ" ? "i" : c.toLowerCase())).join("");

function nameKey(label: string | null, builtin: string | undefined | null, translations: Map<string, string>) {
  if (label === null) return `builtin:${builtin}`;
  const normalized = lower(label);
  const translated = translations.get(normalized);
  return translated ? `builtin:${translated}` : `name:${normalized}`;
}

/** Dos grupos son "el mismo" si coinciden aquí: sin mirar mayúsculas, ni el idioma de los nombres por defecto. */
export const groupNameKey = (g: { name: string | null; builtin: string | null }) =>
  nameKey(g.name, g.builtin, GROUP_TRANSLATIONS);
export const fieldNameKey = (f: { label: string | null; builtin?: string | null }) =>
  nameKey(f.label, f.builtin, FIELD_TRANSLATIONS);
export const typeNameKey = (typeName: string) => lower(typeName);

/**
 * Plantilla nueva a partir de la actual: los campos con key deben existir ya (el cliente no puede inventar keys
 * ni recuperar una borrada) y los que vienen sin key reciben una. Solo un campo por defecto puede ir sin
 * etiqueta. Los repetidos y el límite de campos solo se rechazan si el cambio los introduce: lo que dejó una
 * migración o una unión se puede conservar y reducir.
 */
export function resolveTemplate(current: TemplateField[], incoming: TemplateFieldInput[]): TemplateField[] {
  const existing = new Map(current.map((f) => [f.key, f]));
  if (incoming.length > MAX_TEMPLATE_FIELDS && incoming.some((f) => f.key === undefined)) {
    throw new InvalidTemplateError(`Una plantilla admite como máximo ${MAX_TEMPLATE_FIELDS} campos.`);
  }
  const keys = new Set<string>();
  const names = new Map<string, boolean>(); // nombre -> ¿lo trae un campo nuevo o renombrado?
  return incoming.map(({ key, label, type }) => {
    const before = key === undefined ? undefined : existing.get(key);
    if (key !== undefined && !before) {
      throw new InvalidTemplateError(`El campo "${label ?? key.slice(0, 40)}" tiene una key que no está en la plantilla.`);
    }
    if (label === null && !(before && before.label === null)) {
      throw new InvalidTemplateError("La etiqueta es obligatoria.");
    }
    const field: TemplateField = {
      key: key ?? generateFieldKey(), label, type, ...(label === null ? { builtin: before!.builtin } : {}),
    };
    if (keys.has(field.key)) throw new InvalidTemplateError("Hay dos campos con la misma key.");
    const normalized = fieldNameKey(field);
    const changed = !before || before.label !== label;
    const seen = names.get(normalized);
    if (seen !== undefined && (seen || changed)) {
      throw new InvalidTemplateError(`Hay dos campos con la etiqueta "${label ?? normalized.slice("builtin:".length)}".`);
    }
    keys.add(field.key);
    names.set(normalized, changed);
    return field;
  });
}

/**
 * Fusiona `patch` sobre `current` por key. Las keys que no vienen no se tocan (también los datos sobrantes, de
 * campos que la ficha ya no tiene); null o vacío elimina la key; solo se puede dar valor a una key de la
 * plantilla de la ficha.
 */
export function mergeExtra(
  current: Record<string, string>, patch: Record<string, string | null>, template: TemplateField[],
): Record<string, string> {
  const allowed = new Set(template.map((f) => f.key));
  const merged = new Map(Object.entries(current));
  for (const [key, raw] of Object.entries(patch)) {
    const value = raw?.trim() ? raw : null;
    // Una key que no está en la plantilla solo se admite para borrar un valor que ya existe.
    if (!allowed.has(key) && !(value === null && merged.has(key))) {
      throw new InvalidExtraError(`El campo "${key.slice(0, 40)}" no está en la plantilla.`);
    }
    if (value === null) merged.delete(key);
    else if (value.length > MAX_EXTRA_VALUE) {
      throw new InvalidExtraError(`El campo "${key}" supera ${MAX_EXTRA_VALUE} caracteres.`);
    } else merged.set(key, value);
  }
  return Object.fromEntries(merged);
}

/**
 * Al cambiar de grupo o de tipo: cada valor que la plantilla nueva no tiene pasa al campo de igual nombre si
 * está vacío. Lo que no encaja se queda con su key, como dato sobrante.
 */
export function relocateValues(
  extra: Record<string, string>,
  names: ReadonlyMap<string, { label: string | null; builtin?: string | null }>,
  template: TemplateField[],
): Record<string, string> {
  const own = new Set(template.map((f) => f.key));
  const result = new Map(Object.entries(extra));
  for (const [key, value] of Object.entries(extra)) {
    const known = names.get(key);
    if (own.has(key) || !known) continue;
    const target = template.find((f) => !result.has(f.key) && fieldNameKey(f) === fieldNameKey(known));
    if (!target) continue;
    result.delete(key);
    result.set(target.key, value);
  }
  return Object.fromEntries(result);
}
