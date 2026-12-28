// El separador de escena que elige la persona (ADR 0019). Lo usan el editor, las preferencias y la demo.
export const DEFAULT_SEPARATOR = "* * *";
export const SEPARATOR_MAX = 10;

/** Saltos de línea, caracteres de control y mitades sueltas: no caben en una línea ni en un DOCX. */
const FORBIDDEN = /[\p{Cc}\p{Cs}\u2028\u2029\uFFFE\uFFFF]/gu;

/** Solo espacios, caracteres de formato u otros que no se dibujan. No se prohíben: unen emojis (U+200D). */
const INVISIBLE = /^[\s\p{Cf}\p{Default_Ignorable_Code_Point}]*$/u;

/** Con algo que se vea; sin ello cuenta como vacío. */
export const isVisible = (value: string) => !INVISIBLE.test(value);

/** Por puntos de código: un emoji cuenta como un carácter, no como dos. */
export const clipSeparator = (value: string) => [...value].slice(0, SEPARATOR_MAX).join("");

/** Ya limpio: de 1 a 10 caracteres en una línea, con alguno visible. */
export function isValidSeparator(value: string): boolean {
  return isVisible(value) && [...value].length <= SEPARATOR_MAX && value.search(FORBIDDEN) === -1;
}

/** De lo escrito en el campo a lo que se usa: sin lo que no cabe ni espacios en los extremos; vacío o invisible es el inicial. */
export function cleanSeparator(value: string): string {
  const clipped = clipSeparator(value.replace(FORBIDDEN, "").trim()).trim();
  return isVisible(clipped) ? clipped : DEFAULT_SEPARATOR;
}

/** Como cadena de CSS (`content`): entre comillas y con comillas y barras escapadas. */
export function cssString(value: string): string {
  return `"${value.replace(/[\\"]/g, "\\$&").replace(/[\n\r\f]/g, " ")}"`;
}
