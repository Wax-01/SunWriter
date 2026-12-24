// Dónde poner el cursor al pasar de una escena mostrada a su hoja: se pulsa sobre un texto sin editor y, cuando la
// hoja lo reemplaza, el cursor debe quedar en el mismo sitio.

/** `block`: párrafo o separador, contando desde 0. `offset`: caracteres desde el comienzo de ese bloque. */
export type CaretAt = "start" | "end" | { block: number; offset: number };

/** Lo que se usa de un documento de ProseMirror. */
type DocLike = { childCount: number; child(index: number): { nodeSize: number; content: { size: number } } };

/** La posición de ProseMirror. El texto pudo cambiar entretanto (una copia recuperada): se ajusta a lo que haya. */
export function caretPosition(doc: DocLike, at: CaretAt): number | "start" | "end" {
  if (typeof at === "string") return at;
  if (at.block >= doc.childCount) return "end";
  let start = 0;
  for (let i = 0; i < at.block; i++) start += doc.child(i).nodeSize;
  const { size } = doc.child(at.block).content;
  return start + 1 + Math.min(Math.max(0, at.offset), size);
}

/**
 * De caracteres vistos a posiciones del editor: cada mención ocupa una sola, mida lo que mida su nombre.
 * `mentions`: el largo del nombre de las menciones que quedan antes del punto.
 */
export const positionOffset = (characters: number, mentions: readonly number[]) =>
  characters - mentions.reduce((total, length) => total + length - 1, 0);

/** El sitio del texto bajo el cursor del ratón. `root` es el elemento cuyos hijos son los bloques. */
export function caretFromPoint(root: Element, x: number, y: number): CaretAt {
  let node: Node | null = null;
  let offset = 0;
  if (typeof document.caretPositionFromPoint === "function") {
    const caret = document.caretPositionFromPoint(x, y);
    node = caret?.offsetNode ?? null;
    offset = caret?.offset ?? 0;
  } else {
    const range = document.caretRangeFromPoint?.(x, y); // Safari
    node = range?.startContainer ?? null;
    offset = range?.startOffset ?? 0;
  }
  const block = [...root.children].findIndex((child) => child.contains(node));
  if (!node || block === -1) return "end"; // debajo del texto
  const before = document.createRange();
  before.setStart(root.children[block], 0);
  before.setEnd(node, offset);
  // Una mención tocada en parte cuenta entera: el cursor queda detrás de ella.
  const mentions = [...root.children[block].querySelectorAll("[data-mention]")].filter((m) => before.intersectsNode(m));
  let characters = before.toString().length;
  const last = mentions.at(-1);
  if (last?.contains(node)) {
    const inside = document.createRange();
    inside.setStart(last, 0);
    inside.setEnd(node, offset);
    characters += (last.textContent?.length ?? 0) - inside.toString().length;
  }
  return { block, offset: positionOffset(characters, mentions.map((m) => m.textContent?.length ?? 0)) };
}
