// Menciones sin navegador: cuándo abrir y cerrar el buscador de `@`, filtro y orden, armado del nodo y nombres
// actuales dentro de un documento (ADR 0010).
import type { Transaction } from "@tiptap/pm/state";
import type { Entity } from "@/lib/entities/client";
import type { DocNode } from "@/server/manuscript/content";

/** Tras qué puede escribirse la `@`: comienzo del párrafo, espacio o signo de apertura. Nunca tras una letra. */
const OPENING = /^$|^[\s—«(¿¡"“‘']$/;

/**
 * La `@` que se está escribiendo, a partir del texto del párrafo hasta el cursor (cada mención cuenta como un
 * carácter `\ufffc`). Solo se mira la última `@`.
 */
export function matchTrigger(textBefore: string): { index: number; query: string } | null {
  const index = textBefore.lastIndexOf("@");
  if (index === -1 || !OPENING.test(textBefore.charAt(index - 1))) return null;
  const query = textBefore.slice(index + 1);
  return query.includes("\ufffc") ? null : { index, query };
}

/**
 * El buscador se cierra solo: un espacio justo después de la `@`, o nada que coincida y ya más de 3 palabras.
 * `results` es null mientras no se sepa qué fichas hay.
 */
export function closesItself(query: string, results: number | null): boolean {
  if (/^\s/.test(query)) return true;
  return results === 0 && query.trim().split(/\s+/).length > 3;
}

/**
 * true si el autor escribió el carácter que está en `pos` con esta transacción. Mover el cursor, pegar, soltar,
 * cortar o deshacer no abren el buscador.
 */
export function typedAt(transaction: Transaction, pos: number): boolean {
  if (!transaction.docChanged || transaction.getMeta("paste") || transaction.getMeta("history$")) return false;
  if (["paste", "drop", "cut"].includes(transaction.getMeta("uiEvent"))) return false;
  return transaction.mapping.maps.some((map, i) => {
    let inserted = false;
    const rest = transaction.mapping.slice(i + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      if (rest.map(newStart, -1) <= pos && pos < rest.map(newEnd, 1)) inserted = true;
    });
    return inserted;
  });
}

/** Sin mayúsculas ni acentos. */
export const normalizeName = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Las fichas cuyo nombre contiene lo escrito: primero las que empiezan así y, dentro, las del libro antes. */
export function searchEntities(entities: readonly Entity[], query: string): Entity[] {
  const wanted = normalizeName(query.trim());
  return entities
    .flatMap((entity) => {
      const at = normalizeName(entity.name).indexOf(wanted);
      return at === -1 ? [] : [{ entity, rank: (at === 0 ? 0 : 2) + (entity.source === "series" ? 1 : 0) }];
    })
    .sort((a, b) => a.rank - b.rank || a.entity.name.localeCompare(b.entity.name))
    .map(({ entity }) => entity);
}

/** Lo único que se guarda de una mención. */
export const mentionNode = (entity: Pick<Entity, "id" | "name">): DocNode => ({
  type: "mention",
  attrs: { id: entity.id, label: entity.name },
});

/** Las fichas mencionadas, una por mención (con repetidas) y en orden de aparición. */
export function mentionedIds(doc: DocNode): string[] {
  const own = doc.type === "mention" && typeof doc.attrs?.id === "string" ? [doc.attrs.id] : [];
  return [...own, ...(doc.content ?? []).flatMap(mentionedIds)];
}

/**
 * El documento con el nombre actual en cada mención conocida (`names`: id en minúsculas → nombre). Devuelve el
 * mismo objeto si no cambia nada.
 */
export function withCurrentNames(doc: DocNode, names: ReadonlyMap<string, string>): DocNode {
  if (doc.type === "mention") {
    const id = doc.attrs?.id;
    const name = typeof id === "string" ? names.get(id.toLowerCase()) : undefined;
    return name === undefined || name === doc.attrs?.label ? doc : { ...doc, attrs: { ...doc.attrs, label: name } };
  }
  if (!doc.content) return doc;
  let changed = false;
  const content = doc.content.map((child) => {
    const next = withCurrentNames(child, names);
    changed ||= next !== child;
    return next;
  });
  return changed ? { ...doc, content } : doc;
}
