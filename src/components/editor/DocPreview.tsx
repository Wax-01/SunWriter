"use client";

import type { ReactNode } from "react";
import type { DocNode } from "@/server/manuscript/content";
import { MentionText } from "./mentions";

// Muestra un documento sin editor: las escenas no abiertas, la vista previa de un conflicto y las de solo lectura.
// Entiende más que el editor (saltos de línea y bloques desconocidos) para no esconder texto.
function render(node: DocNode, key: number): ReactNode {
  if (typeof node.text === "string" || node.type === "mention") {
    let content: ReactNode =
      typeof node.text === "string" ? node.text : <MentionText id={String(node.attrs?.id ?? "")} label={String(node.attrs?.label ?? "")} />;
    for (const mark of node.marks ?? []) {
      if (mark.type === "bold") content = <strong>{content}</strong>;
      if (mark.type === "italic") content = <em>{content}</em>;
    }
    return <span key={key}>{content}</span>;
  }
  if (node.type === "horizontalRule") return <hr key={key} />;
  if (node.type === "hardBreak") return <br key={key} />;
  const children = (node.content ?? []).map(render);
  return node.type === "paragraph" ? <p key={key}>{children}</p> : <div key={key}>{children}</div>;
}

export function DocPreview({ blocks }: { blocks: readonly DocNode[] }) {
  return <div className="sheet-text">{blocks.map(render)}</div>;
}
