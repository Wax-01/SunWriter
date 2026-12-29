// Utilidades puras de texto para los diccionarios.
import type { Dictionary } from "./dictionaries/es";

/** Reemplaza {clave} por su valor. Si falta el valor, deja el marcador tal cual. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}

/** Con separador de miles según el idioma, también con cuatro cifras («2.150», «2,150»). */
export function formatNumber(value: number, lang: string): string {
  return new Intl.NumberFormat(lang, { useGrouping: "always" }).format(value);
}

/** "45 segundos", "1 minuto", "3 minutos": redondea hacia arriba para no decir un tiempo menor al real. */
export function formatWait(seconds: number, time: Dictionary["errors"]["time"]): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return s === 1 ? time.secondOne : fill(time.secondOther, { n: s });
  const m = Math.ceil(s / 60);
  return m === 1 ? time.minuteOne : fill(time.minuteOther, { n: m });
}

/**
 * Fecha y hora locales: "hoy, 19:00", "mañana, 9:05", "ayer, 23:40"; otro día, con la fecha. El día se cuenta por
 * el calendario del equipo, no por tramos de 24 horas.
 */
export function formatDayTime(date: Date, lang: string, now: Date = new Date()): string {
  const midnight = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = (midnight(date) - midnight(now)) / 86_400_000;
  if (Math.abs(days) > 1) return new Intl.DateTimeFormat(lang, { dateStyle: "medium", timeStyle: "short" }).format(date);
  const day = new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(days, "day");
  return `${day}, ${new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(date)}`;
}
