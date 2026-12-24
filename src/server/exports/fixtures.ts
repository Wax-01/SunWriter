// Documentos de ejemplo para las pruebas de la exportación.
import type { DocNode } from "../manuscript/content";

export const text = (value: string, ...marks: string[]): DocNode => ({
  type: "text", text: value, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
export const p = (...content: (DocNode | string)[]): DocNode => ({
  type: "paragraph", content: content.map((c) => (typeof c === "string" ? text(c) : c)),
});
export const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });
export const mention = (id: string, label: string): DocNode => ({ type: "mention", attrs: { id, label } });
