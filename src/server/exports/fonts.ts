// Las letras de los títulos de capítulo que se incrustan al exportar (assets/fonts, licencia SIL OFL 1.1) y qué
// caracteres tiene cada una. Las claves son las de la preferencia de la hoja: `serif` es Georgia, que no se puede
// copiar, y va con Gelasio (mide igual); `sans`, la del sistema, con Liberation Sans.
import { readFileSync } from "node:fs";
import path from "node:path";

// next.config.ts incluye esta carpeta en la salida del build (outputFileTracingIncludes).
export const FONTS_ROOT = path.join(process.cwd(), "assets", "fonts");

const FILES = {
  serif: ["gelasio", "Gelasio-Regular.ttf"],
  literata: ["literata", "Literata-Regular.ttf"],
  geist: ["geist", "Geist-Regular.ttf"],
  sans: ["liberation-sans", "LiberationSans-Regular.ttf"],
} as const;

export type TitleFontKey = keyof typeof FILES;

export const fontFile = (key: TitleFontKey) => path.join(FONTS_ROOT, ...FILES[key]);

type Ranges = [number, number][];

/**
 * Rangos de puntos de código de la tabla `cmap` de un TTF. Solo lee los formatos 4 (hasta U+FFFF) y 12 (todo
 * Unicode), que son los de estas letras. Un punto de un rango del formato 4 puede no tener dibujo: para esto basta.
 */
function cmapRanges(font: Buffer): Ranges {
  const tables = font.readUInt16BE(4);
  let cmap = -1;
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (font.toString("latin1", record, record + 4) === "cmap") cmap = font.readUInt32BE(record + 8);
  }
  if (cmap < 0) throw new Error("La letra no tiene tabla cmap");

  const ranges: Ranges = [];
  for (let i = 0; i < font.readUInt16BE(cmap + 2); i++) {
    const table = cmap + font.readUInt32BE(cmap + 4 + i * 8 + 4);
    const format = font.readUInt16BE(table);
    if (format === 4) {
      const segments = font.readUInt16BE(table + 6) / 2;
      for (let s = 0; s < segments; s++) {
        const end = font.readUInt16BE(table + 14 + s * 2);
        const start = font.readUInt16BE(table + 16 + segments * 2 + s * 2);
        if (start !== 0xffff) ranges.push([start, end]);
      }
    } else if (format === 12) {
      for (let g = 0; g < font.readUInt32BE(table + 12); g++) {
        const group = table + 16 + g * 12;
        ranges.push([font.readUInt32BE(group), font.readUInt32BE(group + 4)]);
      }
    }
  }
  return ranges;
}

const coverage = new Map<TitleFontKey, Ranges>();

/** Si esa letra puede escribir todo el texto. */
export function fontSupports(key: TitleFontKey, text: string): boolean {
  let ranges = coverage.get(key);
  if (!ranges) coverage.set(key, (ranges = cmapRanges(readFileSync(fontFile(key)))));
  return [...text].every((char) => {
    const code = char.codePointAt(0)!;
    return ranges.some(([from, to]) => code >= from && code <= to);
  });
}
