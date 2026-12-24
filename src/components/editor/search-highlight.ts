// Resalta la coincidencia de una búsqueda con una decoración: no toca el documento, así que no guarda nada ni entra
// en deshacer. Se quita al cambiar el texto.
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Range } from "@/lib/search/client";

const key = new PluginKey<DecorationSet>("search-highlight");
const className = "rounded-sm bg-(--selection) text-(--selection-text)";

export const SearchHighlight = Extension.create({
  name: "searchHighlight",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const next = tr.getMeta(key) as Range | null | undefined;
            if (next) return DecorationSet.create(tr.doc, [Decoration.inline(next.start, next.end, { class: className, "data-search-match": "" })]);
            return next === null || tr.docChanged ? DecorationSet.empty : set.map(tr.mapping, tr.doc);
          },
        },
        props: {
          decorations(state) {
            return key.getState(state);
          },
        },
      }),
    ];
  },
});

/** Pone el cursor delante de la coincidencia, la resalta y la deja a la vista. */
export function showMatch(editor: Editor, range: Range) {
  const { view } = editor;
  const at = view.state.doc.resolve(range.start);
  view.dispatch(view.state.tr.setSelection(TextSelection.near(at)).setMeta(key, range));
  view.focus();
  view.dom.querySelector("[data-search-match]")?.scrollIntoView({ block: "center" });
}

export function clearMatch(editor: Editor) {
  if (key.getState(editor.state)?.find().length) editor.view.dispatch(editor.state.tr.setMeta(key, null));
}
