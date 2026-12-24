import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { translateExportError } from "./export-errors";
import { formatDayTime } from "./format";

const now = new Date(2026, 11, 24, 12, 0);

describe.each([
  ["es", es],
  ["en", en],
])("translateExportError (%s)", (lang, dict) => {
  const say = (code: string, retryAfterSeconds?: number) =>
    translateExportError(dict.errors, { status: 409, code, message: "RESPALDO", retryAfterSeconds }, lang, now);

  it("tiene texto propio para cada código de los trabajos y de la descarga", () => {
    for (const code of [
      "file_too_large", "paragraph_too_large", "too_many_elements", "conversion_failed", "interrupted",
      "export_not_ready", "export_failed", "export_expired",
    ] as const) {
      expect(say(code), code).toBe(dict.errors.export[code]);
    }
  });

  it("el tope diario dice la hora desde la que se puede, y si es mañana", () => {
    for (const [seconds, when] of [[3600, new Date(2026, 11, 24, 13, 0)], [13 * 3600, new Date(2026, 11, 25, 1, 0)]] as const) {
      expect(say("rate_limited", seconds)).toBe(dict.errors.export.rate_limited.replace("{when}", formatDayTime(when, lang, now)));
    }
    expect(say("rate_limited", 13 * 3600)).toContain(lang === "es" ? "mañana" : "tomorrow");
  });

  it("redondea la hora hacia arriba", () => {
    expect(say("rate_limited", 61)).toContain(formatDayTime(new Date(2026, 11, 24, 12, 2), lang, now));
  });

  it("sin Retry-After no inventa una hora", () => {
    expect(say("rate_limited")).toBe(dict.errors.export.rate_limited_unknown);
  });

  it("sin conexión y sin sesión usan los textos generales", () => {
    expect(say("network")).toBe(dict.errors.api.network);
    expect(say("unauthenticated")).toBe(dict.errors.api.unauthenticated);
  });

  it("un código desconocido usa el texto genérico, no el del servidor", () => {
    expect(say("algo_nuevo")).toBe(dict.errors.api.unknown);
  });
});
