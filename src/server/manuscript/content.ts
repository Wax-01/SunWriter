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
 * (a personajes y lugares) aportan su nombre, igual que se verán al exportar. `resolveMention` (opcional)
 * decide ese texto; sin él se usa el `label` guardado en el documento.
 */
export function docToText(doc: DocNode, resolveMention: (node: DocNode) => string = mentionLabel): string {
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
    else if (item.type === "mention") current += resolveMention(item);
    if (item.content?.length) {
      const isTextBlock = item.content.some((c) => typeof c.text === "string" || c.type === "mention");
      if (isTextBlock) stack.push("end-block");
      for (let i = item.content.length - 1; i >= 0; i--) stack.push(item.content[i]);
    }
  }
  flush();
  return blocks.join("\n");
}

const mentionLabel = (node: DocNode) => String(node.attrs?.label ?? "");

/** Resuelve cada mención con el nombre actual de su ficha (`names`: id en minúsculas → nombre). */
export function mentionNames(names: ReadonlyMap<string, string>): (node: DocNode) => string {
  return (node) => {
    const id = node.attrs?.id;
    return (typeof id === "string" ? names.get(id.toLowerCase()) : undefined) ?? mentionLabel(node);
  };
}

/** Una letra o una cifra. No `\p{N}`: Postgres no toma «½» ni «²» por cifras. */
const WORD_CHARACTER = /[\p{L}\p{Nd}\p{Nl}]/u;

/** Lo separado por espacios que tenga alguna letra o cifra: una raya o un signo sueltos no son una palabra. */
export function countWords(text: string): number {
  return text.split(/\s+/u).filter((part) => WORD_CHARACTER.test(part)).length;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Fichas mencionadas en el documento (nodos `mention` con `attrs.id`). `ids`: UUID en minúsculas, sin
 * repetir y en orden de aparición. `ignored`: ids de tipo string que no son UUID (no pueden existir).
 * Un `id` ausente o que no es string no cuenta en ninguna lista. Recorrido iterativo, como los demás.
 */
export function extractMentionIds(doc: DocNode): { ids: string[]; ignored: string[] } {
  const ids = new Set<string>();
  const ignored = new Set<string>();
  const stack: DocNode[] = [doc];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.type === "mention") {
      const id = node.attrs?.id;
      if (typeof id === "string") {
        if (UUID_RE.test(id)) ids.add(id.toLowerCase());
        else ignored.add(id);
      }
    }
    if (node.content?.length) {
      for (let i = node.content.length - 1; i >= 0; i--) stack.push(node.content[i]);
    }
  }
  return { ids: [...ids], ignored: [...ignored] };
}
