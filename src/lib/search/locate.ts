// Encontrar en el documento la coincidencia de un fragmento. El fragmento es un trozo literal de un párrafo, así que
// se busca ese mismo texto: no hay que repetir en el navegador la regla de tildes de Postgres.
import type { DocNode } from "@/server/manuscript/content";
import type { Fragment, Range } from "./client";

export type FragmentMatch = {
  /** El texto del fragmento. */
  text: string;
  /** La coincidencia, relativa al fragmento. */
  match: Range;
  /** Los fragmentos anteriores de la escena, en orden. */
  previous: Fragment[];
};

/** Un párrafo como texto, y la posición del editor donde empieza y acaba cada carácter. */
function blockText(block: DocNode, start: number) {
  let text = "";
  const from: number[] = [];
  const to: number[] = [];
  let pos = start;
  for (const node of block.content ?? []) {
    if (node.type === "mention") {
      // Se lee entera, pero en el editor ocupa una sola posición.
      const name = String(node.attrs?.label ?? "");
      for (let i = 0; i < name.length; i++) {
        from.push(pos);
        to.push(pos + 1);
      }
      text += name;
      pos += 1;
    } else {
      const own = node.text ?? "\n"; // un salto de línea también ocupa una posición
      for (let i = 0; i < own.length; i++) {
        from.push(pos);
        to.push(pos + 1);
        pos += 1;
      }
      text += own;
    }
  }
  return { text, from, to };
}

type Block = ReturnType<typeof blockText>;
/** Un carácter del documento leído: párrafo y posición en su texto. */
type Spot = { block: number; at: number };

/** Los párrafos como texto. */
function readBlocks(doc: DocNode): Block[] {
  const blocks: Block[] = [];
  let pos = 0;
  for (const block of doc.content ?? []) {
    if (block.type !== "paragraph") {
      pos += 1; // el separador
      continue;
    }
    blocks.push(blockText(block, pos + 1));
    // Abrir y cerrar el párrafo, más lo que lleva dentro.
    pos += 2 + (block.content ?? []).reduce((size, node) => size + (node.text?.length ?? 1), 0);
  }
  return blocks;
}

/** La primera aparición de `text` cuyo carácter `offset` queda en `from` o después. */
function findFrom(blocks: Block[], text: string, offset: number, from: Spot): Spot | null {
  for (let block = from.block; block < blocks.length; block++) {
    const min = block === from.block ? Math.max(0, from.at - offset) : 0;
    const at = blocks[block].text.indexOf(text, min);
    if (at !== -1) return { block, at };
  }
  return null;
}

/**
 * Las posiciones de ProseMirror de la coincidencia, o null si el texto ya no está. `doc` lleva en cada mención su
 * nombre actual. Los fragmentos se buscan en orden, cada uno después de lo que resaltó el anterior: así un texto
 * repetido, o contenido en un párrafo anterior, no se confunde. Se avanza hasta la última coincidencia y no hasta el
 * final del fragmento porque dos fragmentos de un párrafo pueden solaparse.
 */
export function locateMatch(doc: DocNode, { text, match, previous }: FragmentMatch): Range | null {
  if (!text) return null;
  const blocks = readBlocks(doc);
  const start: Spot = { block: 0, at: 0 };
  let cursor = start;
  for (const fragment of previous) {
    const first = fragment.matches[0];
    const last = fragment.matches.at(-1);
    if (!first || !last) continue;
    const found = findFrom(blocks, fragment.text, first.start, cursor);
    // El que ya no está se omite.
    if (found) cursor = { block: found.block, at: found.at + last.end };
  }
  const found = findFrom(blocks, text, match.start, cursor) ?? findFrom(blocks, text, match.start, start);
  if (!found) return null;
  const { from, to } = blocks[found.block];
  return { start: from[found.at + match.start], end: to[found.at + match.end - 1] };
}
