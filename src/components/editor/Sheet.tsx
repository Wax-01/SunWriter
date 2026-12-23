"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { nodeInputRule } from "@tiptap/core";
import Bold from "@tiptap/extension-bold";
import Document from "@tiptap/extension-document";
import HorizontalRule from "@tiptap/extension-horizontal-rule";
import Italic from "@tiptap/extension-italic";
import Paragraph from "@tiptap/extension-paragraph";
import Text from "@tiptap/extension-text";
import { Placeholder, UndoRedo } from "@tiptap/extensions";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import { Asterisk, TextB, TextItalic } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { SceneSaver } from "@/lib/editor/autosave";
import { caretPosition, type CaretAt } from "@/lib/editor/caret";
import { countWords, docToText, type DocNode } from "@/server/manuscript/content";
import { sceneBodyClasses } from "./SceneFlow";

/** El separador se escribe con `***`, sin necesidad de un espacio detrás. */
const SceneBreak = HorizontalRule.extend({
  addInputRules() {
    return [nodeInputRule({ find: /^\*\*\*$/, type: this.type })];
  },
});

const COUNT_DELAY = 300;

type SheetProps = {
  content: DocNode;
  saver: SceneSaver;
  editable: boolean;
  /** Nombre accesible del texto. */
  label: string;
  /** Dónde va la barra de formato: fuera del texto, para que siga a la vista al desplazarse. */
  toolbar: HTMLElement | null;
  dict: Dictionary["editor"]["sheet"];
  /** Si la persona entró aquí desde el texto, dónde dejar el cursor. Se consume al leerlo. */
  takeEntry: () => CaretAt | null;
  /** Una flecha en el borde del texto pasa a la escena vecina. false si no hay. */
  onLeave: (direction: "previous" | "next") => boolean;
  onWords: (words: number) => void;
  /** El autor cambió el texto. */
  onType: () => void;
};

// Una escena en TipTap: párrafos, negrita, cursiva y separador. Se monta de nuevo por cada escena que se abre.
export function Sheet({ content: opened, saver, editable, label, toolbar, dict, takeEntry, onLeave, onWords, onType }: SheetProps) {
  const counting = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Si la hoja se vuelve a montar (la escena cambió de sitio en la página), manda lo último escrito, no lo que se abrió.
  const [content] = useState(() => saver.content() ?? opened);

  const editor = useEditor({
    immediatelyRender: false,
    extensions: [
      Document,
      Text,
      Paragraph,
      Bold,
      Italic,
      SceneBreak,
      UndoRedo,
      Placeholder.configure({ placeholder: dict.placeholder, showOnlyWhenEditable: false }),
    ],
    content: content.content?.length ? content : { type: "doc", content: [{ type: "paragraph" }] },
    editable,
    editorProps: {
      attributes: {
        class: `sheet-text ${sceneBodyClasses}`,
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": label,
      },
      handleKeyDown: (view, event) => {
        const direction = event.key === "ArrowUp" ? "previous" : event.key === "ArrowDown" ? "next" : null;
        if (!direction || event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return false;
        const { selection, doc } = view.state;
        if (!selection.empty) return false;
        const edge = direction === "next" ? doc.childCount - 1 : 0;
        if (selection.$head.index(0) !== edge || !view.endOfTextblock(direction === "next" ? "down" : "up")) return false;
        return onLeave(direction);
      },
      // Sin saltos de línea dentro de un párrafo: lo pegado con <br> pasa a párrafos (si no, se juntarían las palabras).
      transformPastedHTML: (html) => html.replace(/<br\b[^>]*>/gi, "</p><p>"),
    },
    // Solo se llama cuando el autor cambia el texto: abrir una escena no guarda nada.
    onUpdate: ({ editor }) => {
      const doc = editor.state.doc; // inmutable: se serializa al copiar o guardar, no en cada tecla
      saver.change(() => doc.toJSON() as DocNode);
      onType();
      clearTimeout(counting.current);
      counting.current = setTimeout(() => onWords(countWords(docToText(doc.toJSON() as DocNode))), COUNT_DELAY);
    },
  });

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable, false);
  }, [editor, editable]);

  useEffect(() => {
    const at = editor && takeEntry();
    if (at) editor.commands.focus(caretPosition(editor.state.doc, at));
  }, [editor, takeEntry]);

  useEffect(() => () => clearTimeout(counting.current), []);

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({ bold: Boolean(editor?.isActive("bold")), italic: Boolean(editor?.isActive("italic")) }),
  });

  const buttons = [
    { label: dict.bold, text: null, hint: dict.bold, Icon: TextB, pressed: active?.bold ?? false, shortcut: "Control+B Meta+B", run: () => editor?.chain().focus().toggleBold().run() },
    { label: dict.italic, text: null, hint: dict.italic, Icon: TextItalic, pressed: active?.italic ?? false, shortcut: "Control+I Meta+I", run: () => editor?.chain().focus().toggleItalic().run() },
    { label: dict.separator, text: dict.separatorShort, hint: dict.separatorHint, Icon: Asterisk, pressed: undefined, shortcut: undefined, run: () => editor?.chain().focus().setHorizontalRule().run() },
  ];

  return (
    <>
      {toolbar &&
        createPortal(
          <div role="group" aria-label={dict.format} className="flex gap-1">
            {buttons.map(({ label, text, hint, Icon, pressed, shortcut, run }) => (
              <button
                key={label}
                type="button"
                aria-label={label}
                title={hint}
                aria-pressed={pressed}
                aria-keyshortcuts={shortcut}
                disabled={!editable}
                // El clic no debe quitar la selección del texto.
                onMouseDown={(event) => event.preventDefault()}
                onClick={run}
                className="inline-flex h-9 min-w-9 items-center justify-center gap-1.5 rounded-control px-2 text-sm text-text-muted hover:bg-sheet hover:text-text active:bg-divider aria-pressed:bg-divider aria-pressed:text-text disabled:cursor-not-allowed disabled:text-disabled-text"
              >
                <Icon aria-hidden="true" size={20} />
                {text}
              </button>
            ))}
          </div>,
          toolbar,
        )}
      <EditorContent editor={editor} />
    </>
  );
}
