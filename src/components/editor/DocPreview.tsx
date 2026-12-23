import type { ReactNode } from "react";
import type { DocNode } from "@/server/manuscript/content";

// Muestra un documento sin editor: la vista previa de un conflicto y las escenas de solo lectura. Entiende más
// que el editor (menciones, saltos de línea y bloques desconocidos) para no esconder texto.
function render(node: DocNode, key: number): ReactNode {
  if (typeof node.text === "string") {
    let content: ReactNode = node.text;
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") content = <strong>{content}</strong>;
      if (mark.type === "italic") content = <em>{content}</em>;
    }
    return <span key={key}>{content}</span>;
  }
  if (node.type === "horizontalRule") return <hr key={key} />;
  if (node.type === "hardBreak") return <br key={key} />;
  if (node.type === "mention") return <span key={key}>{String(node.attrs?.label ?? "")}</span>;
  const children = (node.content ?? []).map(render);
  return node.type === "paragraph" ? <p key={key}>{children}</p> : <div key={key}>{children}</div>;
}

export function DocPreview({ blocks }: { blocks: readonly DocNode[] }) {
  return <div className="sheet-text">{blocks.map(render)}</div>;
}
