// Documento del editor (JSON de TipTap / ProseMirror): validación y texto plano derivado.
// La validación es un recorrido iterativo (con pila propia), no recursivo: un JSON con anidamiento
// malicioso no puede desbordar la pila del servidor. No se restringen los tipos de nodo: los decide
// la configuración del editor (UI); aquí solo se garantiza la forma y se ponen topes.

export type DocNode = {
  type: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type: string; attrs?: Record<string, unknown> }[];
  content?: DocNode[];
};

export const MAX_DEPTH = 64;
export const MAX_NODES = 200_000;
export const EMPTY_DOC: DocNode = { type: "doc", content: [] };

const ALLOWED_KEYS = new Set(["type", "text", "attrs", "marks", "content"]);
const isPlainObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export class InvalidDocumentError extends Error {}

export function validateDoc(input: unknown): DocNode {
  if (!isPlainObject(input) || input.type !== "doc") throw new InvalidDocumentError("La raíz debe ser { type: 'doc' }");
  const stack: [unknown, number][] = [[input, 1]];
  let count = 0;
  while (stack.length) {
    const [node, depth] = stack.pop()!;
    if (++count > MAX_NODES) throw new InvalidDocumentError(`El documento supera ${MAX_NODES} nodos`);
    if (depth > MAX_DEPTH) throw new InvalidDocumentError(`El documento supera ${MAX_DEPTH} niveles`);
    if (!isPlainObject(node)) throw new InvalidDocumentError("Cada nodo debe ser un objeto");
    for (const key of Object.keys(node)) {
      if (!ALLOWED_KEYS.has(key)) throw new InvalidDocumentError(`Propiedad no permitida en un nodo: ${key}`);
    }
    if (typeof node.type !== "string" || node.type.length === 0 || node.type.length > 64) {
      throw new InvalidDocumentError("type inválido");
    }
    if (node.text !== undefined && typeof node.text !== "string") throw new InvalidDocumentError("text inválido");
    if (node.attrs !== undefined && !isPlainObject(node.attrs)) throw new InvalidDocumentError("attrs inválido");
    if (node.marks !== undefined) {
      if (!Array.isArray(node.marks)) throw new InvalidDocumentError("marks inválido");
      for (const m of node.marks) {
        if (!isPlainObject(m) || typeof m.type !== "string") throw new InvalidDocumentError("mark inválida");
      }
    }
    if (node.content !== undefined) {
      if (!Array.isArray(node.content)) throw new InvalidDocumentError("content debe ser una lista");
      for (const child of node.content) stack.push([child, depth + 1]);
    }
  }
  return input as DocNode;
}

/**
 * Texto plano para búsqueda y conteo de palabras. Bloques separados por salto de línea; las menciones
 * (a personajes y lugares) aportan su nombre, igual que se verán al exportar.
 */
export function docToText(doc: DocNode): string {
  const blocks: string[] = [];
  let current = "";
  const flush = () => {
    if (current.trim()) blocks.push(current.trim());
    current = "";
  };
  // Recorrido en profundidad, en orden, con pila propia.
  const stack: (DocNode | "end-block")[] = [doc];
  while (stack.length) {
    const item = stack.pop()!;
    if (item === "end-block") {
      flush();
      continue;
    }
    if (typeof item.text === "string") current += item.text;
    else if (item.type === "hardBreak") current += "\n";
    else if (item.type === "mention") current += String(item.attrs?.label ?? "");
    if (item.content?.length) {
      const isTextBlock = item.content.some((c) => typeof c.text === "string" || c.type === "mention");
      if (isTextBlock) stack.push("end-block");
      for (let i = item.content.length - 1; i >= 0; i--) stack.push(item.content[i]);
    }
  }
  flush();
  return blocks.join("\n");
}

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/u).length : 0;
}
