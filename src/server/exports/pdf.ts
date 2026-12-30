// Conversor a PDF (pdfmake, JS puro). Incrusta Liberation Serif (assets/fonts, licencia SIL OFL 1.1).
import path from "node:path";
import pdfmake from "pdfmake";
import type { Content, TDocumentDefinitions } from "pdfmake/interfaces";
import { fontFile, fontSupports, FONTS_ROOT, type TitleFontKey } from "./fonts";
import { pdfSupports } from "../../lib/exports/pdf-glyphs";
import type { Block, Book, Run, TitleFormat } from "./document";
import { LAYOUT, SCENE_SEPARATOR, TITLE_SIZES } from "./format";

// next.config.ts incluye esta carpeta en la salida del build (outputFileTracingIncludes).
const FONT_DIR = path.join(process.cwd(), "assets", "fonts", "liberation-serif");
const font = (variant: string) => path.join(FONT_DIR, `LiberationSerif-${variant}.ttf`);

/** Las letras de los títulos solo traen la redonda: es lo único que se les pide. */
const titleFamily = (key: TitleFontKey) => {
  const file = fontFile(key);
  return { normal: file, bold: file, italics: file, bolditalics: file };
};

pdfmake.setFonts({
  Serif: { normal: font("Regular"), bold: font("Bold"), italics: font("Italic"), bolditalics: font("BoldItalic") },
  serif: titleFamily("serif"),
  literata: titleFamily("literata"),
  geist: titleFamily("geist"),
  sans: titleFamily("sans"),
});
// El documento no pide nada de fuera: ni URLs ni más archivos que las fuentes.
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((file) => path.resolve(file).startsWith(FONTS_ROOT + path.sep));

// Una secuencia sin espacios más ancha que la línea es un problema en pdfmake: la parte midiendo todo lo que queda,
// línea tras línea, y pdfkit guarda cada medición (con unas 20 000 letras seguidas se agotan 2 GB); y si la forman
// tramos con marcas distintas, los pone todos en la misma línea y se salen de la página. Con miles de espacios
// seguidos pasa algo parecido: tarda el cuadrado, porque solo admite cortar después del último. Ver ADR 0011.
/** Caben en una línea aun siendo los caracteres más anchos; ninguna palabra corriente llega. */
const MAX_UNBROKEN = 30;

export type Piece = Run & { breakAfter: boolean };

/**
 * Los tramos, cortados para que haya un punto donde pasar de línea cada MAX_UNBROKEN caracteres sin espacio y cada
 * MAX_UNBROKEN espacios seguidos. No agrega ni quita texto: juntos son el mismo. El espacio duro cuenta como letra,
 * porque ahí tampoco se corta la línea.
 */
export function splitUnbroken(runs: Run[]): Piece[] {
  const out: Piece[] = [];
  // Siguen de un tramo al siguiente.
  let length = 0; // caracteres sin espacio
  let spaces = 0; // espacios seguidos
  for (const run of runs) {
    let text = "";
    const push = (value: string, breakAfter: boolean) => {
      if (value) out.push({ ...run, text: value, breakAfter });
    };
    for (const char of run.text) { // por puntos de código: nunca parte un par sustituto
      length = char === " " || char === "\n" ? 0 : length + 1;
      spaces = char === " " ? spaces + 1 : 0;
      if (length === MAX_UNBROKEN || spaces === MAX_UNBROKEN) {
        // El carácter va solo: es el que se marca con "break-all".
        push(text, false);
        push(char, true);
        text = "";
        length = 0;
        spaces = 0;
        continue;
      }
      text += char;
    }
    push(text, false);
  }
  return out;
}

function blockContent(block: Block, separator: string): Content {
  if (block.type === "separator") return { text: separator, alignment: "center" };
  const runs = block.runs.filter((r) => r.text);
  // Un párrafo sin texto no ocuparía ninguna línea.
  if (runs.length === 0) return { text: "\u00a0" };
  return {
    text: splitUnbroken(runs).map((r) => ({
      text: r.text, bold: r.bold, italics: r.italic, ...(r.breakAfter ? { wordBreak: "break-all" as const } : {}),
    })),
    leadingIndent: LAYOUT.indent,
  };
}

/** El título del capítulo. Si a la letra elegida le falta algún símbolo, va en Liberation Serif. */
function headingContent(heading: string, { font: chosen, size, align }: TitleFormat): Content {
  return {
    text: heading,
    alignment: align ?? "center",
    margin: [0, 0, 0, 24],
    pageBreak: "before",
    ...(chosen && fontSupports(chosen, heading) ? { font: chosen } : {}),
    ...(size ? { fontSize: TITLE_SIZES[size] } : {}),
  };
}

export function toPdf(book: Book): Promise<Buffer> {
  const content: Content[] = [{ text: book.title, alignment: "center", margin: [0, LAYOUT.coverOffset, 0, 0] }];
  if (book.author) content.push({ text: book.author, alignment: "center" });
  const separator = pdfSupports(book.separator) ? book.separator : SCENE_SEPARATOR;
  for (const chapter of book.chapters) {
    const blocks = chapter.blocks.map((block) => blockContent(block, separator));
    if (chapter.heading) content.push(headingContent(chapter.heading, book.titleFormat), ...blocks);
    // Sin título: el salto de página lo lleva lo primero que haya.
    else content.push({ stack: blocks.length > 0 ? blocks : [{ text: "\u00a0" }], pageBreak: "before" });
  }

  const definition: TDocumentDefinitions = {
    pageSize: { width: LAYOUT.pageWidth, height: LAYOUT.pageHeight },
    pageMargins: LAYOUT.margin,
    info: { title: book.title, ...(book.author ? { author: book.author } : {}), creator: "SunWriter" },
    defaultStyle: { font: "Serif", fontSize: LAYOUT.fontSize, lineHeight: LAYOUT.lineSpacing },
    // La portada no lleva número; la numeración empieza en 1 con el texto.
    footer: (page: number) => (page === 1 ? null : { text: String(page - 1), alignment: "center", margin: [0, 30, 0, 0] }),
    content,
  };
  return pdfmake.createPdf(definition).getBuffer();
}
