// Utilidades puras de texto para los diccionarios.
import type { Dictionary } from "./dictionaries/es";

/** Reemplaza {clave} por su valor. Si falta el valor, deja el marcador tal cual. */
export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in values ? String(values[key]) : m));
}

/** "45 segundos", "1 minuto", "3 minutos": redondea hacia arriba para no decir un tiempo menor al real. */
export function formatWait(seconds: number, time: Dictionary["errors"]["time"]): string {
  const s = Math.max(1, Math.ceil(seconds));
  if (s < 60) return s === 1 ? time.secondOne : fill(time.secondOther, { n: s });
  const m = Math.ceil(s / 60);
  return m === 1 ? time.minuteOne : fill(time.minuteOther, { n: m });
}
