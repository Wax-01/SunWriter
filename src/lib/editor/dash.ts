// Guion corto a raya al teclear (ADR 0019): al empezar un párrafo o tras un espacio, y `--` en cualquier sitio.
export const EM_DASH = "—";

/**
 * `textBefore` es el párrafo hasta el cursor, con lo recién tecleado. Devuelve cuántos caracteres del final se
 * cambian por una raya, o 0 si se queda como está (palabras compuestas y rangos).
 */
export function dashLength(textBefore: string): number {
  if (!textBefore.endsWith("-")) return 0;
  const before = textBefore.slice(0, -1);
  // `--`, o un guion tras una raya ya puesta: queda una sola.
  if (before.endsWith("-") || before.endsWith(EM_DASH)) return 2;
  return before === "" || /\s$/.test(before) ? 1 : 0;
}
