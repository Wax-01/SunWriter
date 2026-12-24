// Comparación de documentos, qué entiende el editor de ellos y las dos salidas de un conflicto de versión.
import type { ManuscriptApi } from "@/lib/manuscript/client";
import type { DocNode } from "@/server/manuscript/content";
import type { ApiError } from "@/i18n/auth-errors";

/**
 * Forma canónica: las claves ordenadas, porque Postgres reordena las de `jsonb` y el mismo documento vuelve
 * distinto como texto. La profundidad está acotada por el servidor (64), así que se puede recorrer en recursión.
 */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

/** Iguales para el autor: una escena vacía es la misma con `content: []` o con un párrafo vacío. */
export function sameDocument(a: DocNode, b: DocNode): boolean {
  return canonical(normalize(a)) === canonical(normalize(b));
}

function normalize(doc: DocNode): DocNode {
  const blocks = doc.content ?? [];
  const empty = blocks.length === 1 && blocks[0].type === "paragraph" && !blocks[0].content?.length;
  return { type: "doc", content: empty ? [] : blocks.map(withoutNames) };
}

/** El nombre de una mención depende de la ficha, no de lo que escribió el autor: no cuenta como diferencia. */
function withoutNames(node: DocNode): DocNode {
  if (node.type === "mention" && typeof node.attrs?.id === "string") {
    return { ...node, attrs: { id: node.attrs.id } };
  }
  return node.content ? { ...node, content: node.content.map(withoutNames) } : node;
}

const KNOWN_MARKS = new Set(["bold", "italic"]);
const hasAttrs = (attrs: DocNode["attrs"]) => Boolean(attrs && Object.values(attrs).some((v) => v !== null && v !== undefined));

const unknownMarks = (node: DocNode) => (node.marks ?? []).some((m) => !KNOWN_MARKS.has(m.type) || hasAttrs(m.attrs));

/** Una mención entera: con id y nombre, y sin nada más que el editor fuera a perder. */
function isMention(leaf: DocNode): boolean {
  if (leaf.type !== "mention" || leaf.text !== undefined || leaf.content?.length) return false;
  // `mentionSuggestionChar` lo añade la extensión de TipTap y no aporta nada.
  const { id, label, mentionSuggestionChar, ...rest } = leaf.attrs ?? {};
  void mentionSuggestionChar;
  return typeof id === "string" && id !== "" && typeof label === "string" && label !== "" && !hasAttrs(rest);
}

/**
 * true si el documento trae algo que este editor descartaría al abrirlo (un nodo desconocido o una mención mal
 * formada). Entonces se muestra en solo lectura y no se guarda.
 */
export function hasUnsupportedContent(doc: DocNode): boolean {
  if (doc.type !== "doc" || hasAttrs(doc.attrs) || doc.text !== undefined || doc.marks?.length) return true;
  return (doc.content ?? []).some((block) => {
    if (hasAttrs(block.attrs) || block.marks?.length || block.text !== undefined) return true;
    if (block.type === "horizontalRule") return Boolean(block.content?.length);
    if (block.type !== "paragraph") return true;
    return (block.content ?? []).some((leaf) => {
      if (unknownMarks(leaf)) return true;
      if (leaf.type === "mention") return !isMention(leaf);
      return leaf.type !== "text" || !leaf.text || hasAttrs(leaf.attrs) || Boolean(leaf.content?.length);
    });
  });
}

export type FirstDifference = {
  /** Índice del primer bloque (párrafo o separador) distinto; -1 si los documentos son iguales. */
  block: number;
  /** Caracteres iguales al comienzo de ese bloque, para saltarlos si el párrafo es muy largo. */
  offset: number;
};

/** Lo que se ve de una hoja del párrafo: su texto o, si es una mención, su nombre. */
const leafText = (leaf: DocNode) => leaf.text ?? (leaf.type === "mention" ? String(leaf.attrs?.label ?? "") : "");
const blockText = (block: DocNode | undefined) => (block?.content ?? []).map(leafText).join("");

export function firstDifference(a: DocNode, b: DocNode): FirstDifference {
  const blocksOf = (doc: DocNode) => (normalize(doc).content!.length ? doc.content! : []);
  const left = blocksOf(a);
  const right = blocksOf(b);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const [l, r] = [left[i], right[i]];
    if (l && r && canonical(withoutNames(l)) === canonical(withoutNames(r))) continue;
    const x = blockText(left[i]);
    const y = blockText(right[i]);
    let offset = 0;
    while (offset < x.length && offset < y.length && x[offset] === y[offset]) offset++;
    return { block: i, offset };
  }
  return { block: -1, offset: 0 };
}

/** Caracteres iguales a partir de los cuales se salta el comienzo de un párrafo. */
const LONG_PREFIX = 300;
const CONTEXT = 80;
const MAX_BLOCKS = 12;

/** Los bloques desde un poco antes de la primera diferencia. Una mención nunca se parte: queda entera o se salta. */
export function excerpt(doc: DocNode, { block, offset }: FirstDifference): { blocks: DocNode[]; skipped: boolean } {
  const all = doc.content ?? [];
  if (block < 0) return { blocks: all.slice(0, MAX_BLOCKS), skipped: false };
  if (offset > LONG_PREFIX) {
    let skip = offset - CONTEXT;
    const [first, ...rest] = all.slice(block, block + MAX_BLOCKS);
    const content = (first?.content ?? []).flatMap((leaf) => {
      const length = leafText(leaf).length;
      const cut = Math.min(skip, length);
      skip -= cut;
      if (cut > 0 && cut === length) return [];
      if (leaf.text === undefined) {
        skip = 0;
        return [leaf];
      }
      return [{ ...leaf, text: leaf.text.slice(cut) }];
    });
    return { blocks: first ? [{ ...first, content }, ...rest] : [], skipped: true };
  }
  const start = Math.max(0, block - 1);
  return { blocks: all.slice(start, start + MAX_BLOCKS), skipped: start > 0 };
}

/** Lo ya hecho al guardar como escena nueva: reintentar (también tras recargar) no crea otra. */
export type CopyProgress = { sceneId?: string; version?: number; saved?: boolean };

export type CopyResult =
  | { ok: true; sceneId: string; /** false: quedó al final del capítulo. */ moved: boolean }
  | { ok: false; error: ApiError };

/**
 * «Guardar la mía como escena nueva»: la crea, le guarda el texto y la mueve justo debajo de la original.
 * `progress` se va rellenando y se anuncia con `onProgress`, así un reintento sigue donde quedó. Si la escena creada
 * antes ya no existe, o alguien le puso otro texto, se crea otra.
 */
export async function saveAsNewScene(
  api: Pick<ManuscriptApi, "createScene" | "saveContent" | "getScene" | "moveScene">,
  input: { chapterId: string; title: string; content: DocNode; originalId: string; nextId: string | null },
  progress: CopyProgress,
  onProgress: () => Promise<unknown> = async () => {},
): Promise<CopyResult> {
  if (progress.sceneId) {
    const current = await api.getScene(progress.sceneId);
    if (!current.ok && current.error.status !== 404) return current;
    if (current.ok && sameDocument(current.data.content, input.content)) progress.saved = true;
    else if (current.ok && sameDocument(current.data.content, { type: "doc" })) {
      progress.saved = false;
      progress.version = current.data.version;
    } else {
      delete progress.sceneId;
      delete progress.saved;
    }
  }
  if (!progress.sceneId) {
    const created = await api.createScene(input.chapterId, input.title);
    if (!created.ok) return created;
    progress.sceneId = created.data.id;
    progress.version = created.data.version;
    await onProgress();
  }
  const sceneId = progress.sceneId;
  if (!progress.saved) {
    const saved = await api.saveContent(sceneId, input.content, progress.version!);
    if (!saved.ok) {
      if (saved.error.code !== "version_conflict") return saved;
      // El envío llegó dos veces: si el servidor tiene justo este texto, está guardado.
      const current = await api.getScene(sceneId);
      if (!current.ok) return current;
      if (!sameDocument(current.data.content, input.content)) return saved;
    }
    progress.saved = true;
    await onProgress();
  }
  // La copia se creó al final del capítulo: si la original ya es la última, no hay nada que mover.
  if (input.nextId === null || input.nextId === sceneId) return { ok: true, sceneId, moved: true };
  const moved = await api.moveScene(sceneId, { afterId: input.originalId, beforeId: input.nextId });
  return { ok: true, sceneId, moved: moved.ok };
}

export type Overwrite =
  | { ok: true; version: number }
  /** La escena cambió desde que se mostró: hay que enseñar este texto antes de reemplazarlo. */
  | { ok: false; changed: { content: DocNode; version: number } }
  | { ok: false; error: ApiError };

/**
 * «Quedarme con la mía»: comprueba que el servidor sigue en la versión que se mostró, guarda en el historial el
 * texto que se va a reemplazar y devuelve la versión sobre la que escribir. Si la escena vuelve a cambiar
 * entretanto, el guardado será otra vez un conflicto.
 */
export async function prepareOverwrite(
  api: Pick<ManuscriptApi, "getScene" | "createVersion">,
  sceneId: string,
  shownVersion: number,
): Promise<Overwrite> {
  const current = await api.getScene(sceneId);
  if (!current.ok) return current;
  if (current.data.version !== shownVersion) {
    return { ok: false, changed: { content: current.data.content, version: current.data.version } };
  }
  const copy = await api.createVersion(sceneId);
  if (!copy.ok) return copy;
  return { ok: true, version: current.data.version };
}
