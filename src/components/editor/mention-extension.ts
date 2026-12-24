// El nodo `mention` en el editor: la extensión oficial de TipTap con sus ajustes (ADR 0010).
import { Mention } from "@tiptap/extension-mention";
import { PluginKey } from "@tiptap/pm/state";
import type { SuggestionProps } from "@tiptap/suggestion";
import type { MentionStore } from "@/lib/editor/mention-store";
import { closesItself, matchTrigger, searchEntities, typedAt } from "@/lib/editor/mentions";

/** El buscador tal como lo pide el editor: qué se ha escrito y dónde. */
export type PickerRequest = Pick<SuggestionProps, "query" | "range" | "clientRect">;

type Options = {
  store: MentionStore;
  unavailable: string;
  onPicker: (request: PickerRequest | null) => void;
  /** true si el buscador usó la tecla. */
  onPickerKey: (event: KeyboardEvent) => boolean;
};

type PluginState = { active: boolean; range: { from: number } };

/** Une el editor (que se crea una vez) con el buscador (que se redibuja): si está abierto y quién usa las teclas. */
export function createPickerBridge() {
  let open = false;
  let handler: (event: KeyboardEvent) => boolean = () => false;
  return {
    isOpen: () => open,
    setOpen: (value: boolean) => void (open = value),
    listen: (next: (event: KeyboardEvent) => boolean) => void (handler = next),
    press: (event: KeyboardEvent) => handler(event),
  };
}

export function createMentionExtension({ store, unavailable, onPicker, onPickerKey }: Options) {
  const pickerKey = new PluginKey<PluginState>("mention-picker");
  const lookup = (attrs: Record<string, unknown>) => store.lookup(String(attrs.id), String(attrs.label));

  const extension = Mention.extend({
    // Solo `{id, label}`: la extensión guardaría además con qué carácter se abrió el buscador.
    addAttributes() {
      const { id, label } = this.parent!() as Record<"id" | "label", object>;
      return { id, label };
    },
    // Lo pegado sin id o sin nombre no es una mención: dejaría la escena en solo lectura.
    parseHTML() {
      return [
        {
          tag: 'span[data-type="mention"]',
          getAttrs: (element) => (element.getAttribute("data-id") && element.getAttribute("data-label") ? null : false),
        },
      ];
    },
    // El nombre que se ve es el actual de la ficha, sin tocar el documento.
    addNodeView() {
      return ({ node: initial }) => {
        let node = initial;
        const dom = document.createElement("span");
        dom.className = "mention";
        const paint = () => {
          const { name, missing, highlighted } = lookup(node.attrs);
          const id = String(node.attrs.id);
          const title = missing ? unavailable : "";
          // Cada aviso del almacén llega a todas las menciones: solo se escribe lo que cambió.
          if (dom.getAttribute("data-mention") !== id) dom.setAttribute("data-mention", id);
          dom.toggleAttribute("data-missing", missing);
          dom.toggleAttribute("data-highlighted", highlighted);
          if (dom.title !== title) dom.title = title;
          if (dom.textContent !== name) dom.textContent = name;
        };
        paint();
        const unsubscribe = store.subscribe(paint);
        return {
          dom,
          update(next) {
            if (next.type !== node.type) return false;
            node = next;
            paint();
            return true;
          },
          ignoreMutation: () => true,
          destroy: unsubscribe,
        };
      };
    },
  }).configure({
    deleteTriggerWithBackspace: true, // si no, Retroceso deja una `@`
    // Al copiar va solo el nombre, sin `@`.
    renderText: ({ node }) => lookup(node.attrs).name,
    renderHTML: ({ options, node }) => ["span", options.HTMLAttributes, lookup(node.attrs).name],
    suggestion: {
      char: "@",
      pluginKey: pickerKey,
      allowSpaces: true,
      dismissOnOutsideClick: false,
      findSuggestionMatch: ({ $position }) => {
        const before = $position.parent.textBetween(0, $position.parentOffset, undefined, "\ufffc");
        const match = matchTrigger(before);
        if (!match) return null;
        const range = { from: $position.start() + match.index, to: $position.pos };
        return { range, query: match.query, text: `@${match.query}` };
      },
      shouldShow: ({ editor, range, query, transaction }) => {
        // `editor.state` es todavía el anterior a la transacción.
        const previous = pickerKey.getState(editor.state);
        const staying = previous?.active && transaction.mapping.map(previous.range.from) === range.from;
        if (!staying && !typedAt(transaction, range.from)) return false;
        const { status, entities } = store.getState();
        return !closesItself(query, status === "ready" ? searchEntities(entities, query).length : null);
      },
      render: () => ({
        onStart: ({ query, range, clientRect }) => onPicker({ query, range, clientRect }),
        onUpdate: ({ query, range, clientRect }) => onPicker({ query, range, clientRect }),
        onExit: () => onPicker(null),
        onKeyDown: ({ event }) => onPickerKey(event),
      }),
    },
  });

  return { extension, pickerKey };
}
