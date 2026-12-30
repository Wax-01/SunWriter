// Del JSON de TipTap a un modelo común de párrafos y separadores, del que parten los dos conversores.
// Como en manuscript/content.ts, los recorridos usan pila propia: un documento muy anidado no desborda la del
// servidor. Los tipos de nodo no están limitados: uno desconocido sale como su texto, sin fallar.
import { chapterLabel, chapterNumbers, type ChapterNumbering, type TitleAlign } from "../../lib/editor/chapter-label";
import type { DocNode } from "../manuscript/content";
import { SCENE_SEPARATOR, TEXTS, type ExportLocale } from "./format";
import type { Preferences } from "../preferences/schemas";

export type Run = { text: string; bold: boolean; italic: boolean };
export type Block = { type: "paragraph"; runs: Run[] } | { type: "separator" };
export type TitleFormat = {
  font: Preferences["sheetFont"] | null;
  size: Preferences["sheetFontSize"] | null;
  align: TitleAlign | null;
};
/** `heading` vacío: el capítulo empieza en página nueva sin título. */
export type Chapter = { heading: string; blocks: Block[] };
export type Book = {
  title: string;
  titleFormat: TitleFormat;
  author: string | null;
  /** Lo que se escribe en cada bloque `separator`. */
  separator: string;
  chapters: Chapter[];
};

/** Caracteres que XML no admite (romperían el DOCX) y mitades sueltas de un par sustituto. */
const UNSAFE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uD800-\uDFFF\uFFFE\uFFFF]/gu;

/** Texto apto para los dos formatos. Los saltos de línea quedan como "\n"; el tabulador, como espacio. */
export function cleanText(text: string): string {
  return text.replace(/\r\n?|[\u2028\u2029]/g, "\n").replace(UNSAFE, "").replace(/\t/g, " ");
}

/** Para títulos y nombres: una sola línea. */
// Por líneas y no con /\s*\n\s*/g, que tarda el cuadrado ante muchos espacios seguidos sin salto.
export const cleanLine = (text: string) =>
  cleanText(text).split("\n").map((line) => line.trim()).filter(Boolean).join(" ");

const isInline = (n: DocNode) => typeof n.text === "string" || n.type === "mention" || n.type === "hardBreak";

/** Bloques habituales de TipTap: aunque caigan dentro de otro párrafo, su texto no se pega al de al lado. */
const BLOCK_TYPES = new Set([
  "paragraph", "heading", "blockquote", "codeBlock", "bulletList", "orderedList", "listItem", "taskList",
  "taskItem", "table", "tableRow", "tableCell", "tableHeader",
]);

/**
 * Bloques de un documento. `names` son los nombres actuales de las fichas por id (en minúsculas); si una mención no
 * está, se usa el `label` guardado. La mención sale como texto plano, sin marcas.
 */
export function docToBlocks(doc: DocNode, names: ReadonlyMap<string, string>): Block[] {
  const blocks: Block[] = [];
  let runs: Run[] | null = null; // párrafo abierto
  let pendingBreak = false; // hay que saltar de línea antes del siguiente texto del párrafo
  // Se lleva aparte: mirar el final del tramo obliga a copiarlo entero, y en cada bloque anidado sería cuadrático.
  let endsInBreak = false;

  const flush = () => {
    if (runs) blocks.push({ type: "paragraph", runs });
    runs = null;
    pendingBreak = false;
  };
  const append = (text: string, bold = false, italic = false) => {
    if (!text) return;
    runs ??= [];
    if (pendingBreak) {
      pendingBreak = false;
      if (runs.length && !endsInBreak && !text.startsWith("\n")) append("\n");
    }
    endsInBreak = text.endsWith("\n");
    const last = runs.at(-1);
    if (last && last.bold === bold && last.italic === italic) last.text += text;
    else runs.push({ text, bold, italic });
  };

  // inline: ya estamos dentro de un párrafo, así que nada de lo de dentro abre otro.
  const stack: ({ node: DocNode; inline: boolean } | "flush" | "break")[] = [{ node: doc, inline: false }];
  while (stack.length) {
    const item = stack.pop()!;
    if (item === "flush") {
      flush();
      continue;
    }
    if (item === "break") {
      pendingBreak = true;
      continue;
    }
    const { node, inline } = item;
    let childrenInline = inline;
    // Un bloque dentro de un párrafo: salto antes y después, para que sus palabras no se peguen.
    if (inline && BLOCK_TYPES.has(node.type)) {
      pendingBreak = true;
      stack.push("break");
    }

    if (node.type === "horizontalRule") {
      flush();
      blocks.push({ type: "separator" });
    } else if (typeof node.text === "string") {
      // Un nodo desconocido con texto propio fuera de un párrafo es un bloque aparte.
      if (!inline && node.type !== "text") {
        flush();
        stack.push("flush");
      }
      const has = (mark: string) => node.marks?.some((m) => m.type === mark) ?? false;
      append(cleanText(node.text), has("bold"), has("italic"));
    } else if (node.type === "hardBreak") {
      append("\n");
    } else if (node.type === "mention") {
      const { id, label } = node.attrs ?? {};
      const current = typeof id === "string" ? names.get(id.toLowerCase()) : undefined;
      append(cleanLine(current ?? (typeof label === "string" ? label : "")));
    } else if (!inline) {
      // Es un párrafo el nodo "paragraph" y cualquier otro con texto directo y sin párrafos dentro. El resto son
      // contenedores, que separan bloques.
      const children = node.content ?? [];
      const textBlock = node.type === "paragraph" ||
        (node.type !== "doc" && children.some(isInline) && !children.some((c) => c.type === "paragraph"));
      flush();
      if (textBlock) {
        runs = [];
        childrenInline = true;
      }
      stack.push("flush");
    }

    for (let i = (node.content?.length ?? 0) - 1; i >= 0; i--) {
      stack.push({ node: node.content![i], inline: childrenInline });
    }
  }
  flush();
  return blocks;
}

/** El párrafo más largo del libro, en caracteres (unidades de `String.length`). */
export function longestParagraph(book: Book): number {
  let longest = 0;
  for (const chapter of book.chapters) {
    for (const block of chapter.blocks) {
      if (block.type === "paragraph") longest = Math.max(longest, block.runs.reduce((n, r) => n + r.text.length, 0));
    }
  }
  return longest;
}

/**
 * Lo que el conversor crea uno a uno: cada título de capítulo, párrafo y separador, cada tramo después del primero
 * de su párrafo y cada salto de línea. De esto depende la memoria del DOCX (ADR 0011). Cuenta sin copiar el texto.
 */
export function countElements(book: Book): number {
  let count = 0;
  for (const chapter of book.chapters) {
    count += 1;
    for (const block of chapter.blocks) {
      count += 1;
      if (block.type !== "paragraph") continue;
      count += Math.max(block.runs.length - 1, 0);
      for (const { text } of block.runs) {
        for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) count += 1;
      }
    }
  }
  return count;
}

const isEmpty = (b: Block) => b.type === "paragraph" && b.runs.every((r) => !r.text.trim());

/** Sin párrafos vacíos al principio ni al final; los de en medio son del autor. */
function trimBlocks(blocks: Block[]): Block[] {
  const start = blocks.findIndex((b) => !isEmpty(b));
  return start === -1 ? [] : blocks.slice(start, blocks.findLastIndex((b) => !isEmpty(b)) + 1);
}

export type BookInput = {
  title: string;
  author: string | null;
  locale: ExportLocale;
  /** En orden de lectura, con sus escenas. */
  chapters: {
    title: string;
    /** Sin indicar, se numera. */
    numbered?: boolean;
    scenes: { content: DocNode }[];
  }[];
  /** Cómo numera el libro (null: sin elegir, arábigos). Sin indicar, título propio. */
  numbering?: ChapterNumbering | null;
  /** El formato de los títulos de capítulo, el mismo para todo el libro. */
  titleFormat?: TitleFormat;
  names: ReadonlyMap<string, string>;
  /** El elegido por su dueño; sin él, `* * *`. */
  separator?: string;
  /** Entre escenas, una línea en blanco en vez del separador. */
  spaceBetweenScenes?: boolean;
};

/**
 * El libro listo para convertir: entre dos escenas con texto del mismo capítulo va un separador, salvo que el autor ya
 * haya puesto uno al final de la primera o al principio de la segunda. Los suyos no se tocan. Con
 * `spaceBetweenScenes` lo que va es una línea en blanco (un párrafo vacío).
 */
export function buildBook({
  title, author, locale, chapters, numbering = "none",
  titleFormat = { font: null, size: null, align: null }, names, separator = SCENE_SEPARATOR, spaceBetweenScenes,
}: BookInput): Book {
  const between: Block = spaceBetweenScenes ? { type: "paragraph", runs: [] } : { type: "separator" };
  const numbers = chapterNumbers(chapters.map((c) => ({ numbered: c.numbered ?? true })));
  /** Vacío si no lleva ni número ni título: entonces solo hay salto de página. */
  const headingOf = (chapterTitle: string, number: number | null) => {
    const own = cleanLine(chapterTitle);
    // Con título propio, al que no lo tiene se le pone «Capítulo N», como siempre.
    if (numbering === "none" && !own && number !== null) return TEXTS[locale].chapter(number);
    return chapterLabel({ title: own, number }, numbering, { numbered: TEXTS[locale].numbered, untitled: "" });
  };
  return {
    separator,
    titleFormat,
    title: cleanLine(title),
    author: author === null ? null : cleanLine(author),
    chapters: chapters.map((chapter, i) => {
      const scenes = chapter.scenes.map((s) => trimBlocks(docToBlocks(s.content, names))).filter((b) => b.length > 0);
      return {
        heading: headingOf(chapter.title, numbers[i]),
        blocks: scenes.flatMap((blocks, j): Block[] =>
          j === 0 || scenes[j - 1].at(-1)?.type === "separator" || blocks[0].type === "separator"
            ? blocks
            : [between, ...blocks]),
      };
    }),
  };
}
