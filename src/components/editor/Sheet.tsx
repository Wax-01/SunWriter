"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Extension, InputRule, nodeInputRule } from "@tiptap/core";
import { exitSuggestion } from "@tiptap/suggestion";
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
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import type { SceneSaver } from "@/lib/editor/autosave";
import { dashLength, EM_DASH } from "@/lib/editor/dash";
import { caretPosition, type CaretAt } from "@/lib/editor/caret";
import { takeSheetFocus } from "@/lib/editor/sheet-focus";
import { locateMatch } from "@/lib/search/locate";
import { takeTarget } from "@/lib/search/target";
import { mentionedIds, mentionNode, searchEntities, withCurrentNames } from "@/lib/editor/mentions";
import type { Entity } from "@/lib/entities/client";
import { countWords, docToText, type DocNode } from "@/server/manuscript/content";
import { createMentionExtension, createPickerBridge, type PickerRequest } from "./mention-extension";
import { MentionPicker, optionId, type PickerOption } from "./MentionPicker";
import { useMentions, useMentionState } from "./mentions";
import { sceneBodyClasses } from "./SceneFlow";
import { clearMatch, SearchHighlight, showMatch } from "./search-highlight";

/** El separador se escribe con `***`, sin necesidad de un espacio detrás. */
const SceneBreak = HorizontalRule.extend({
  addInputRules() {
    return [nodeInputRule({ find: /^\*\*\*$/, type: this.type })];
  },
});

/**
 * El guion a raya (ADR 0019), como regla de entrada: Ctrl+Z, o Retroceso justo después, devuelven lo escrito. La
 * opción se cambia sin volver a montar el editor.
 */
function createDashRule() {
  let enabled = false;
  /** Lo último que entró componiendo (teclados de móvil): esas reglas llegan sin el texto. */
  let composed = "";
  return {
    setEnabled: (value: boolean) => {
      enabled = value;
    },
    setComposed: (value: string) => {
      composed = value;
    },
    extension: Extension.create({
      name: "dash",
      addInputRules() {
        const { editor } = this;
        return [
          new InputRule({
            find: (textBefore) => {
              const length = dashLength(textBefore);
              return length ? { index: textBefore.length - length, text: textBefore.slice(-length) } : null;
            },
            handler: ({ state, range }) => {
              // Solo al teclear: tras componer otra cosa, el guion que ya estaba (deshecho, por ejemplo) se deja.
              const typed = state.doc !== editor.view.state.doc || composed.endsWith("-");
              if (!enabled || !typed) return null;
              state.tr.insertText(EM_DASH, range.from, range.to);
            },
          }),
        ];
      },
    }),
  };
}

/** El texto de la hoja vacía, que puede cambiar sin volver a montar el editor (al pasar a «sin escenas»). */
function createPlaceholder(initial: string) {
  let text = initial;
  return {
    set: (value: string) => {
      text = value;
    },
    extension: Placeholder.configure({ placeholder: () => text, showOnlyWhenEditable: false }),
  };
}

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
  /** La escena, cuando la hoja ya está en su sitio de la estructura; hasta entonces, null. */
  placedSceneId: string | null;
  /** Una flecha en el borde del texto pasa a la escena vecina. false si no hay. */
  onLeave: (direction: "previous" | "next") => boolean;
  onWords: (words: number) => void;
  /** Las fichas mencionadas en el texto, una por mención. */
  onMentions: (ids: string[]) => void;
  /** El autor cambió el texto. */
  onType: () => void;
  mentionsDict: Dictionary["editor"]["mentions"];
  /** De aquí salen los nombres de los grupos por defecto. */
  entitiesDict: Dictionary["entities"];
  errors: Dictionary["errors"];
  onNotice: (message: string) => void;
  /** Cambia cada vez que se pide saltar a un resultado de la búsqueda. */
  jumpTurn: number;
  /** La búsqueda está abierta: si no, no se resalta nada. */
  searching: boolean;
  /** El guion corto se convierte en raya al teclear. */
  autoDash: boolean;
  /** El separador de escena elegido, para decirlo en el botón. */
  separator: string;
};

// Una escena en TipTap: párrafos, negrita, cursiva, separador y menciones. Se monta de nuevo por cada escena que se abre.
export function Sheet({ content: opened, saver, editable, label, toolbar, dict, takeEntry, placedSceneId, onLeave, onWords, onMentions, onType, mentionsDict, entitiesDict, errors, onNotice, jumpTurn, searching, autoDash, separator }: SheetProps) {
  const counting = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { store, activate } = useMentions();
  const mentionState = useMentionState(store);
  const listId = useId();
  const [picker, setPicker] = useState<PickerRequest | null>(null);
  /** La opción elegida, para lo que se había escrito: al cambiar el texto se vuelve a la primera. */
  const [chosen, setChosen] = useState<{ query: string; index: number } | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [bridge] = useState(createPickerBridge);
  const [dash] = useState(createDashRule);
  const [placeholder] = useState(() => createPlaceholder(dict.placeholder));
  const pointer = useRef("mouse");

  const [mention] = useState(() =>
    createMentionExtension({
      store,
      unavailable: mentionsDict.unavailable,
      onPicker: (request) => {
        if (!request || !bridge.isOpen()) {
          setChosen(null);
          setCreateError(null);
          // Las fichas que no se pudieron cargar se piden otra vez al abrir el buscador.
          if (request && store.getState().status === "error") void store.reload();
        }
        bridge.setOpen(request !== null);
        setPicker(request);
      },
      onPickerKey: bridge.press,
    }),
  );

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
      mention.extension,
      dash.extension,
      UndoRedo,
      SearchHighlight,
      placeholder.extension,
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
      handleDOMEvents: {
        compositionend: (_view, event) => {
          dash.setComposed(event.data);
          return false;
        },
        pointerdown: (_view, event) => {
          pointer.current = event.pointerType;
          return false;
        },
        // Ctrl o Cmd y clic sobre una mención abren la ficha; sin esto ProseMirror seleccionaría el párrafo.
        mousedown: (_view, event) => {
          if (!(event.ctrlKey || event.metaKey) || !(event.target as Element).closest("[data-mention]")) return false;
          event.preventDefault();
          return true;
        },
        click: (_view, event) => {
          const id = (event.target as Element).closest("[data-mention]")?.getAttribute("data-mention");
          // Con el ratón, un clic normal solo coloca el cursor; en pantalla táctil basta un toque.
          if (!id || !(event.ctrlKey || event.metaKey || pointer.current !== "mouse")) return false;
          event.preventDefault();
          activate(id);
          return true;
        },
      },
      handleKeyDown: (view, event) => {
        // Con el buscador abierto las teclas son suyas (las flechas no cambian de escena).
        if (mention.pickerKey.getState(view.state)?.active) return false;
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && view.state.selection.empty) {
          const { nodeBefore, nodeAfter } = view.state.selection.$from;
          const next = [nodeBefore, nodeAfter].find((node) => node?.type.name === "mention");
          if (!next) return false;
          activate(String(next.attrs.id));
          return true;
        }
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
      // Lo que se envía lleva el nombre actual de cada ficha; abrir o renombrar no guardan nada por sí solos.
      saver.change(() => withCurrentNames(doc.toJSON() as DocNode, store.names()));
      onType();
      clearTimeout(counting.current);
      counting.current = setTimeout(() => {
        const json = withCurrentNames(doc.toJSON() as DocNode, store.names());
        onWords(countWords(docToText(json)));
        onMentions(mentionedIds(json));
      }, COUNT_DELAY);
    },
    onBlur: ({ editor }) => {
      if (mention.pickerKey.getState(editor.state)?.active) exitSuggestion(editor.view, mention.pickerKey);
    },
  });

  // --- Buscador de `@` -------------------------------------------------------------------
  const query = picker?.query ?? "";
  const name = query.trim();
  const results = picker ? searchEntities(mentionState.entities, query) : [];
  const options: PickerOption[] = [
    ...results.map((entity) => ({ type: "entity" as const, entity })),
    // Con la lista en camino no se sabe si la ficha ya existe. Si nunca cargó, no hay grupos donde crearla.
    ...(picker && mentionState.status !== "loading" && name && name.length <= 200
      ? mentionState.groups.map((group) => ({ type: "create" as const, group, name }))
      : []),
  ];
  // Sin resultados no hay nada preseleccionado: Intro hace un párrafo nuevo y a «Crear» se llega con la flecha.
  const highlighted =
    chosen?.query === query ? Math.min(chosen.index, options.length - 1) : results.length > 0 ? 0 : -1;

  function insert(entity: Entity, range: { from: number; to: number }) {
    if (!editor) return;
    const { doc, selection } = editor.state;
    const marks = doc.nodeAt(range.from)?.marks.map((mark) => mark.toJSON());
    const spaced = doc.resolve(range.to).nodeAfter?.text?.startsWith(" ");
    editor
      .chain()
      .insertContentAt(
        { from: range.from, to: range.to + (spaced ? 1 : 0) },
        [{ ...mentionNode(entity), marks }, { type: "text", text: " ", marks }],
        // Si mientras tanto el cursor se fue a otra parte, se queda allí.
        { updateSelection: selection.from >= range.from && selection.from <= range.to },
      )
      .run();
  }

  async function pick(option: PickerOption) {
    if (!editor || !picker || mentionState.creating) return;
    if (option.type === "entity") return insert(option.entity, picker.range);
    setCreateError(null);
    // El sitio donde insertar se mueve con lo que se escriba mientras se crea.
    const range = { ...picker.range };
    const written = editor.state.doc.textBetween(range.from, range.to, undefined, "\ufffc");
    const follow = ({ transaction }: { transaction: { mapping: { map(pos: number, assoc: number): number } } }) => {
      range.from = transaction.mapping.map(range.from, 1);
      range.to = transaction.mapping.map(range.to, -1);
    };
    editor.on("transaction", follow);
    const result = await store.create(option.group.id, option.name);
    editor.off("transaction", follow);
    if (!result) return;
    if (!result.ok) {
      const message = "checkFirst" in result ? mentionsDict.checkFirst : translateEntityError(errors, result.error);
      if (bridge.isOpen()) setCreateError(message);
      else onNotice(message);
      return;
    }
    const unchanged =
      !editor.isDestroyed &&
      editor.isEditable && // pudo pasar a solo lectura (conflicto o borrado) mientras se creaba
      range.to <= editor.state.doc.content.size &&
      editor.state.doc.textBetween(range.from, range.to, undefined, "\ufffc") === written;
    if (unchanged) insert(result.entity, range);
    else onNotice(fill(mentionsDict.createdNotInserted, { name: result.entity.name }));
  }

  useEffect(() => {
    bridge.listen((event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        if (options.length === 0) return true;
        const down = event.key === "ArrowDown";
        const index = down ? (highlighted + 1) % options.length : (highlighted <= 0 ? options.length : highlighted) - 1;
        setChosen({ query, index });
        return true;
      }
      if (event.key === "Enter" && highlighted >= 0) {
        void pick(options[highlighted]);
        return true;
      }
      return false;
    });
  });

  // El foco sigue en el texto: la lista y la opción elegida se anuncian desde él.
  useEffect(() => {
    if (!editor || !picker) return;
    const element = editor.view.dom;
    element.setAttribute("aria-haspopup", "listbox");
    element.setAttribute("aria-autocomplete", "list");
    element.setAttribute("aria-controls", listId);
    if (highlighted >= 0) element.setAttribute("aria-activedescendant", optionId(listId, highlighted));
    else element.removeAttribute("aria-activedescendant");
    return () => {
      for (const attribute of ["aria-haspopup", "aria-autocomplete", "aria-controls", "aria-activedescendant"]) {
        element.removeAttribute(attribute);
      }
    };
  }, [editor, picker, highlighted, listId]);

  const closePicker = useCallback(() => {
    if (editor) exitSuggestion(editor.view, mention.pickerKey);
  }, [editor, mention]);

  useEffect(() => {
    if (editor && !editable && bridge.isOpen()) closePicker();
  }, [editor, editable, closePicker, bridge]);

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable, false);
  }, [editor, editable]);

  useEffect(() => dash.setEnabled(autoDash), [dash, autoDash]);

  useEffect(() => {
    placeholder.set(dict.placeholder);
    // Una transacción vacía: la decoración se vuelve a calcular. No cambia el texto ni guarda nada.
    if (editor && !editor.isDestroyed) editor.view.dispatch(editor.state.tr);
  }, [editor, placeholder, dict.placeholder]);

  useEffect(() => {
    const at = editor && takeEntry();
    if (at) editor.commands.focus(caretPosition(editor.state.doc, at));
  }, [editor, takeEntry]);

  // Pedido desde otra página («Nuevo capítulo»): se consume una vez.
  useEffect(() => {
    if (editor && placedSceneId && takeSheetFocus(placedSceneId)) editor.commands.focus("start");
  }, [editor, placedSceneId]);

  // Saltar a un resultado. Con las fichas en camino se espera: el fragmento lleva sus nombres actuales.
  useEffect(() => {
    if (!editor || !placedSceneId || mentionState.status === "loading") return;
    // Un turno después: la hoja ya está en la página.
    const frame = requestAnimationFrame(() => {
      const target = takeTarget(placedSceneId);
      if (!target) return;
      const range = locateMatch(withCurrentNames(editor.state.doc.toJSON() as DocNode, store.names()), target);
      if (range) return showMatch(editor, range);
      clearMatch(editor); // el texto cambió: se abre sin resaltar
      editor.view.dom.closest("[data-flow-scene]")?.scrollIntoView({ block: "start" });
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, placedSceneId, jumpTurn, mentionState.status, store]);

  useEffect(() => {
    if (editor && !searching) clearMatch(editor);
  }, [editor, searching]);

  useEffect(() => () => clearTimeout(counting.current), []);

  const active = useEditorState({
    editor,
    selector: ({ editor }) => ({ bold: Boolean(editor?.isActive("bold")), italic: Boolean(editor?.isActive("italic")) }),
  });

  const buttons = [
    { label: dict.bold, text: null, hint: dict.bold, Icon: TextB, pressed: active?.bold ?? false, shortcut: "Control+B Meta+B", run: () => editor?.chain().focus().toggleBold().run() },
    { label: dict.italic, text: null, hint: dict.italic, Icon: TextItalic, pressed: active?.italic ?? false, shortcut: "Control+I Meta+I", run: () => editor?.chain().focus().toggleItalic().run() },
    { label: dict.separator, text: dict.separatorShort, hint: fill(dict.separatorHint, { separator }), Icon: Asterisk, pressed: undefined, shortcut: undefined, run: () => editor?.chain().focus().setHorizontalRule().run() },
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
      {/* Contenedor posicionado: suelto, el texto oculto (que es `absolute`) alargaría la página entera. */}
      <div className="relative">
        <p role="status" className="sr-only">
          {picker &&
            (mentionState.status === "loading" ? mentionsDict.loading
            : mentionState.status === "error" ? mentionsDict.loadError
            // Lo mismo que se lee en la lista: en un libro sin fichas no es que «ese nombre» no esté.
            : results.length === 0 ? (options.length > 0 ? mentionsDict.noResults : mentionsDict.noEntities)
            : results.length === 1 ? mentionsDict.foundOne
            : fill(mentionsDict.foundOther, { n: results.length }))}
        </p>
      </div>
      {editor && picker && (
        <MentionPicker
          listId={listId}
          options={options}
          active={highlighted}
          status={mentionState.status}
          creating={mentionState.creating}
          error={createError}
          anchor={picker.clientRect}
          editorElement={editor.view.dom}
          dict={mentionsDict}
          groups={mentionState.groups}
          names={entitiesDict}
          onActive={(index) => setChosen({ query, index })}
          onPick={(option) => void pick(option)}
          onOutside={closePicker}
        />
      )}
    </>
  );
}
