// Idiomas de la interfaz. Código puro: lo usan el proxy, el servidor y las pruebas.
export const locales = ["es", "en"] as const;
export type Locale = (typeof locales)[number];

export const defaultLocale: Locale = "es";

/** Cookie donde se recuerda el idioma elegido. La escribe el proxy; no guarda nada sensible. */
export const localeCookieName = "sw_lang";

export const hasLocale = (value: string | null | undefined): value is Locale =>
  typeof value === "string" && (locales as readonly string[]).includes(value);

/**
 * Elige el idioma a partir de la cabecera `Accept-Language`: el de mayor peso `q` que tengamos
 * (se compara solo el idioma, sin región: `es-CO` → `es`). Si no hay ninguno, el idioma por defecto.
 */
export function matchLocale(acceptLanguage: string | null | undefined): Locale {
  if (!acceptLanguage) return defaultLocale;
  const candidates = acceptLanguage
    .split(",")
    .map((part, index) => {
      const [tag, ...params] = part.trim().split(";");
      const qParam = params.map((p) => p.trim()).find((p) => p.toLowerCase().startsWith("q="));
      const q = qParam === undefined ? 1 : Number(qParam.slice(2));
      return { language: tag.trim().toLowerCase().split("-")[0], q, index };
    })
    .filter((c) => c.language !== "" && c.language !== "*" && Number.isFinite(c.q) && c.q > 0)
    // Mayor peso primero; a igual peso, el orden de la cabecera.
    .sort((a, b) => b.q - a.q || a.index - b.index);
  for (const c of candidates) if (hasLocale(c.language)) return c.language;
  return defaultLocale;
}
