// Conversor a DOCX (librería docx). La portada va en su propia sección, sin número; la numeración empieza en 1
// con el texto.
import {
  AlignmentType, Document, Footer, HeadingLevel, Packer, PageNumber, Paragraph, TextRun, type ISectionOptions,
} from "docx";
import type { Block, Book, Run } from "./document";
import { LAYOUT } from "./format";

const twips = (points: number) => Math.round(points * 20);

const centered = (text: string, extra: { spacing?: { before?: number; after?: number } } = {}) =>
  new Paragraph({ alignment: AlignmentType.CENTER, indent: { firstLine: 0 }, children: [new TextRun(text)], ...extra });

/** Un "\n" dentro del texto es un salto de línea, no un párrafo nuevo. */
const textRuns = ({ text, bold, italic }: Run) =>
  text.split("\n").map((line, i) => new TextRun({ text: line, bold, italics: italic, break: i > 0 ? 1 : undefined }));

const blockParagraph = (block: Block, separator: string) =>
  block.type === "separator" ? centered(separator) : new Paragraph({ children: block.runs.flatMap(textRuns) });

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
    children: book.chapters.flatMap((chapter, i) => [
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: i > 0 || undefined, // el primero ya empieza página con la sección
        children: [new TextRun(chapter.heading)],
      }),
      ...chapter.blocks.map((block) => blockParagraph(block, book.separator)),
    ]),
  };

  const font = { font: LAYOUT.docxFont, size: LAYOUT.fontSize * 2 }; // en medios puntos
  const author = book.author ?? "";
  const document = new Document({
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
