// Validación de fichas y plantillas: esquemas zod y las reglas puras de plantilla y `extra`.
import { randomInt } from "node:crypto";
import { z } from "zod";

export const ENTITY_KINDS = ["character", "place"] as const;
export type EntityKind = (typeof ENTITY_KINDS)[number];

/** Campos básicos opcionales de cada tipo (además de name y extra). */
export const KIND_FIELDS = {
  character: ["age", "appearance", "personality", "origin"],
  place: ["description"],
} as const satisfies Record<EntityKind, readonly string[]>;

export const MAX_TEMPLATE_FIELDS = 50;
export const MAX_EXTRA_VALUE = 10_000;
/** Tope de la columna integer de Postgres: un número mayor sería un error 500, no un 400. */
const MAX_VERSION = 2_147_483_647;

// Postgres no admite el carácter nulo ni (en jsonb) medias parejas UTF-16: mejor un 400 que un 500.
const text = z.string().refine((s) => s.isWellFormed() && !s.includes("\u0000"), "Contiene caracteres no válidos.");

const name = text.trim().min(1, "El nombre es obligatorio").max(200);
/** Texto opcional: vacío o solo espacios equivale a null. */
const optionalText = (max: number) =>
  text.max(max).nullable().transform((v) => (v?.trim() ? v : null)).optional();
/**
 * Valores de la plantilla por key. Aquí se comprueba el formato de la key (el de generateFieldKey);
 * que exista en la plantilla y la longitud del valor, en mergeExtra. z.record descarta "__proto__"
 * sin validarlo, así que hay que mirarlo antes, en el objeto recibido.
 */
const extra = z
  .unknown()
  .refine((v) => typeof v !== "object" || v === null || !Object.hasOwn(v, "__proto__"), "Key no válida.")
  .pipe(z.record(z.string().regex(/^f_[a-z0-9]{10}$/), text.nullable()))
  .optional();

const age = optionalText(100);
const longText = optionalText(10_000);
const characterFields = { age, appearance: longText, personality: longText, origin: longText };
const placeFields = { description: longText };

// strictObject: un campo que no corresponde al tipo es un error, no se ignora en silencio.
export const createEntitySchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("character"), name, ...characterFields, extra }),
  z.strictObject({ kind: z.literal("place"), name, ...placeFields, extra }),
]);
export type CreateEntityInput = z.infer<typeof createEntitySchema>;

/**
 * El cuerpo del PATCH no trae kind (es inmutable), así que aquí se admiten los campos de los dos
 * tipos; el servicio rechaza los que no correspondan al tipo de la ficha.
 */
export const updateEntitySchema = z
  .strictObject({
    baseVersion: z.number().int().positive().max(MAX_VERSION),
    name: name.optional(),
    ...characterFields,
    ...placeFields,
    extra,
  })
  // Un PATCH sin nada que cambiar subiría la versión y haría chocar a quien esté editando.
  .refine(
    (patch) =>
      Object.entries(patch).some(([field, v]) => field !== "baseVersion" && field !== "extra" && v !== undefined) ||
      Object.keys(patch.extra ?? {}).length > 0,
    "Indica al menos un campo además de baseVersion",
  );
export type UpdateEntityInput = z.infer<typeof updateEntitySchema>;

const templateFieldInput = z.strictObject({
  key: z.string().optional(),
  label: text.trim().min(1, "La etiqueta es obligatoria").max(100),
  type: z.enum(["text", "long_text"]),
});
export type TemplateFieldInput = z.infer<typeof templateFieldInput>;
export type TemplateField = Required<TemplateFieldInput>;

export const saveTemplateSchema = z.strictObject({
  baseVersion: z.number().int().min(0).max(MAX_VERSION), // 0 = todavía no hay plantilla
  fields: z.array(templateFieldInput).max(MAX_TEMPLATE_FIELDS),
});
export type SaveTemplateInput = z.infer<typeof saveTemplateSchema>;

export const kindSchema = z.enum(ENTITY_KINDS);

// --- Reglas puras ----------------------------------------------------------------------

export class InvalidTemplateError extends Error {}
export class InvalidExtraError extends Error {}

const KEY_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";

/** Key aleatoria, no derivada de la etiqueta: renombrar un campo no la cambia. */
export function generateFieldKey(): string {
  return "f_" + Array.from({ length: 10 }, () => KEY_ALPHABET[randomInt(KEY_ALPHABET.length)]).join("");
}

/**
 * Plantilla nueva a partir de la actual: los campos con key deben existir ya (el cliente no puede
 * inventar keys ni recuperar una borrada) y los que vienen sin key reciben una.
 */
export function resolveTemplate(current: TemplateField[], incoming: TemplateFieldInput[]): TemplateField[] {
  const existing = new Set(current.map((f) => f.key));
  const keys = new Set<string>();
  const labels = new Set<string>();
  return incoming.map(({ key, label, type }) => {
    if (key !== undefined && !existing.has(key)) {
      throw new InvalidTemplateError(`El campo "${label}" tiene una key que no está en la plantilla.`);
    }
    const finalKey = key ?? generateFieldKey();
    if (keys.has(finalKey)) throw new InvalidTemplateError("Hay dos campos con la misma key.");
    const normalized = label.trim().toLowerCase();
    if (labels.has(normalized)) throw new InvalidTemplateError(`Hay dos campos con la etiqueta "${label}".`);
    keys.add(finalKey);
    labels.add(normalized);
    return { key: finalKey, label, type };
  });
}

/**
 * Fusiona `patch` sobre `current` por key. Las keys que no vienen no se tocan (también las huérfanas,
 * de campos ya borrados de la plantilla); null o vacío elimina la key; solo se puede dar valor a una
 * key de la plantilla actual.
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
