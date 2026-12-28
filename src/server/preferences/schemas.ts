// Preferencias de la cuenta: listas de valores, valores por defecto y validación. Es el ÚNICO lugar con
// valores por defecto; agregar una paleta o una letra es agregar un valor a su lista, sin migración (ADR 0008).
// El idioma de la interfaz no es una preferencia de la cuenta: va en una cookie.
import { z } from "zod";
import { defaultPalette, palettes } from "../../lib/palette";

export const MODES = ["light", "dark", "system"] as const;
export const PALETTES = palettes;
export const SHEET_FONTS = ["serif", "sans"] as const;
export const SHEET_FONT_SIZES = ["small", "normal", "large", "xlarge"] as const;

export type Preferences = {
  mode: (typeof MODES)[number];
  palette: (typeof PALETTES)[number];
  sheetFont: (typeof SHEET_FONTS)[number];
  structurePanelCollapsed: boolean;
  entityPanelCollapsed: boolean;
  /** Las menciones se ven resaltadas en el texto. */
  highlightMentions: boolean;
  /** Tamaño de la letra de la hoja. */
  sheetFontSize: (typeof SHEET_FONT_SIZES)[number];
  /** En la hoja no se ven los títulos de las escenas. */
  hideSceneTitles: boolean;
};

export const DEFAULT_PREFERENCES: Readonly<Preferences> = {
  mode: "light",
  palette: defaultPalette,
  sheetFont: "serif",
  structurePanelCollapsed: false,
  entityPanelCollapsed: false,
  highlightMentions: false,
  sheetFontSize: "normal",
  hideSceneTitles: false,
};

const oneOf = <const T extends readonly [string, ...string[]]>(values: T) =>
  z.enum(values, { error: `Valor no válido. Usa uno de: ${values.join(", ")}.` });
const flag = z.boolean({ error: "Debe ser true o false." });

/** Un esquema por preferencia: sirve para validar el PATCH y para leer lo guardado campo a campo. */
const fields = {
  mode: oneOf(MODES),
  palette: oneOf(PALETTES),
  sheetFont: oneOf(SHEET_FONTS),
  structurePanelCollapsed: flag,
  entityPanelCollapsed: flag,
  highlightMentions: flag,
  sheetFontSize: oneOf(SHEET_FONT_SIZES),
  hideSceneTitles: flag,
} satisfies { [K in keyof Preferences]: z.ZodType<Preferences[K]> };

/**
 * Cuerpo del PATCH: solo campos conocidos y con valores válidos, y al menos uno. El catchall rechaza cada campo
 * desconocido con su propio nombre (strictObject, y catchall(never), lo agrupan en un solo error sin campo).
 */
export const updatePreferencesSchema = z
  .object(fields)
  .partial()
  .catchall(z.unknown().refine(() => false, "Preferencia desconocida."))
  .refine((p) => Object.values(p).some((v) => v !== undefined), "Indica al menos una preferencia.");

/** Lo que guarda un PATCH: algunas preferencias (el esquema infiere además una firma de índice por el catchall). */
export type PreferencesUpdate = Partial<Preferences>;

/**
 * Lo guardado más los valores por defecto: un campo ausente, o cuyo valor ya no está en la lista (se quitó
 * una paleta, por ejemplo), se lee como su valor por defecto en vez de fallar.
 */
export function resolvePreferences(stored: unknown): Preferences {
  const source = typeof stored === "object" && stored !== null && !Array.isArray(stored) ? (stored as Record<string, unknown>) : {};
  const out: Record<string, unknown> = { ...DEFAULT_PREFERENCES };
  for (const key of Object.keys(fields) as (keyof Preferences)[]) {
    const parsed = fields[key].safeParse(source[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as Preferences;
}
