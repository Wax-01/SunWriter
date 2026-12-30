// Conversor a DOCX (librería docx). La portada va en su propia sección, sin número; la numeración empieza en 1
// con el texto.
import { readFileSync } from "node:fs";
import {
  AlignmentType, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, TextRun, type ISectionOptions,
} from "docx";
import type { Block, Book, Chapter, Run, TitleFormat } from "./document";
import { fontFile } from "./fonts";
import { LAYOUT, TITLE_SIZES } from "./format";

const twips = (points: number) => Math.round(points * 20);

const centered = (text: string, extra: { spacing?: { before?: number; after?: number }; pageBreakBefore?: true } = {}) =>
  new Paragraph({ alignment: AlignmentType.CENTER, indent: { firstLine: 0 }, children: [new TextRun(text)], ...extra });

/** Un "\n" dentro del texto es un salto de línea, no un párrafo nuevo. */
const textRuns = ({ text, bold, italic }: Run) =>
  text.split("\n").map((line, i) => new TextRun({ text: line, bold, italics: italic, break: i > 0 ? 1 : undefined }));

const blockParagraph = (block: Block, separator: string, pageBreakBefore?: true) =>
  block.type === "separator"
    ? centered(separator, { pageBreakBefore })
    : new Paragraph({ pageBreakBefore, children: block.runs.flatMap(textRuns) });

/**
 * Letra que se pide para el título. Georgia va por su nombre (no se puede copiar) y la del sistema como Arial, que
 * mide igual que Liberation Sans; Literata y Geist viajan dentro del archivo.
 */
const TITLE_FONTS = { serif: "Georgia", literata: "Literata", geist: "Geist", sans: "Arial" } as const;
const EMBEDDED = ["literata", "geist"] as const;
const ALIGNMENTS = { left: AlignmentType.LEFT, center: AlignmentType.CENTER, right: AlignmentType.RIGHT } as const;

/** La letra de los títulos, si es de las que viajan dentro y algún título la usa. */
function embeddedFonts({ chapters, titleFormat }: Book) {
  if (!chapters.some((c) => c.heading)) return [];
  return EMBEDDED.filter((key) => titleFormat.font === key)
    .map((key) => ({ name: TITLE_FONTS[key], data: readFileSync(fontFile(key)) }));
}

function headingParagraph(heading: string, { font, size, align }: TitleFormat, pageBreakBefore: true | undefined) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    pageBreakBefore,
    // Sin elegir, lo pone el estilo.
    alignment: align ? ALIGNMENTS[align] : undefined,
    children: [new TextRun({
      text: heading,
      font: font ? TITLE_FONTS[font] : undefined,
      size: size ? TITLE_SIZES[size] * 2 : undefined,
    })],
  });
}

/** Un capítulo en página nueva. Sin título, el salto lo lleva su primer párrafo. */
function chapterParagraphs(chapter: Chapter, first: boolean, { separator, titleFormat }: Book): Paragraph[] {
  const breakBefore = first ? undefined : true; // el primero ya empieza página con la sección
  if (chapter.heading) {
    return [
      headingParagraph(chapter.heading, titleFormat, breakBefore),
      ...chapter.blocks.map((block) => blockParagraph(block, separator)),
    ];
  }
  if (chapter.blocks.length === 0) return [new Paragraph({ pageBreakBefore: breakBefore })];
  return chapter.blocks.map((block, i) => blockParagraph(block, separator, i === 0 ? breakBefore : undefined));
}

export function toDocx(book: Book): Promise<Buffer> {
  const page = {
    size: { width: twips(LAYOUT.pageWidth), height: twips(LAYOUT.pageHeight) },
    margin: {
      top: twips(LAYOUT.margin), right: twips(LAYOUT.margin),
      bottom: twips(LAYOUT.margin), left: twips(LAYOUT.margin),
    },
  };

  const cover: ISectionOptions = {
    properties: { page },
    children: [
      centered(book.title, { spacing: { before: twips(LAYOUT.coverOffset) } }),
      ...(book.author ? [centered(book.author)] : []),
    ],
  };

  const body: ISectionOptions = {
    properties: { page: { ...page, pageNumbers: { start: 1 } } },
    footers: {
      default: new Footer({
        children: [new Paragraph({
          alignment: AlignmentType.CENTER,
          indent: { firstLine: 0 },
          children: [new TextRun({ children: [PageNumber.CURRENT] })],
        })],
      }),
    },
    children: book.chapters.flatMap((chapter, i) => chapterParagraphs(chapter, i === 0, book)),
  };

  const font = { font: LAYOUT.docxFont, size: LAYOUT.fontSize * 2 }; // en medios puntos
  const author = book.author ?? "";
  const fonts = embeddedFonts(book);
  const document = new Document({
    ...(fonts.length > 0 ? { fonts } : {}),
    title: book.title,
    creator: author,
    lastModifiedBy: author,
    styles: {
      default: {
        document: {
          run: font,
          paragraph: {
            alignment: AlignmentType.LEFT,
            spacing: { line: 240 * LAYOUT.lineSpacing, lineRule: "auto" },
            indent: { firstLine: twips(LAYOUT.indent) },
          },
        },
        // El título de capítulo usa el estilo de Word, para que aparezca en el panel de navegación.
        heading1: {
          run: { ...font, color: "000000" },
          paragraph: { alignment: AlignmentType.CENTER, indent: { firstLine: 0 }, spacing: { after: twips(24) } },
        },
      },
    },
    sections: book.chapters.length > 0 ? [cover, body] : [cover],
  });
  return Packer.toBuffer(document);
}
