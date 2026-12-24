import { Schema } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import type { Entity } from "@/lib/entities/client";
import type { DocNode } from "@/server/manuscript/content";
import { closesItself, matchTrigger, mentionedIds, mentionNode, searchEntities, typedAt, withCurrentNames } from "./mentions";

describe("cuándo se abre el buscador", () => {
  it("al comienzo del párrafo, tras un espacio o tras un signo de apertura", () => {
    for (const before of ["", "Hola ", "—", "«", "(", "¿", "¡", '"', "“", "‘"]) {
      expect(matchTrigger(`${before}@An`), before).toEqual({ index: before.length, query: "An" });
    }
  });

  it("no tras una letra, un número ni una mención", () => {
    for (const before of ["correo", "7", "\ufffc", "."]) expect(matchTrigger(`${before}@ejemplo`), before).toBeNull();
  });

  it("mira la última arroba, también tras un guion largo, y admite espacios en el nombre", () => {
    expect(matchTrigger("@Ana se fue —@Claude Brú")).toEqual({ index: 13, query: "Claude Brú" });
  });

  it("sin arroba, o con una mención por medio, no hay nada", () => {
    expect(matchTrigger("Hola")).toBeNull();
    expect(matchTrigger("@ Ana \ufffc y")).toBeNull();
  });
});

describe("cuándo se cierra solo", () => {
  it("con un espacio justo después de la arroba", () => {
    expect(closesItself(" ", 3)).toBe(true);
    expect(closesItself("", 3)).toBe(false);
  });

  it("sin coincidencias y con más de 3 palabras", () => {
    expect(closesItself("uno dos tres", 0)).toBe(false);
    expect(closesItself("uno dos tres cuatro", 0)).toBe(true);
    expect(closesItself("uno dos tres cuatro", 1)).toBe(false);
    expect(closesItself("uno dos tres cuatro", null)).toBe(false); // todavía no se sabe qué fichas hay
  });
});

describe("solo al escribir la arroba", () => {
  const schema = new Schema({ nodes: { doc: { content: "paragraph+" }, paragraph: { content: "text*" }, text: {} } });
  const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("ab cd")])]);
  const state = EditorState.create({ doc });

  it("la transacción que la inserta cuenta", () => {
    expect(typedAt(state.tr.insertText("@", 4), 4)).toBe(true);
    expect(typedAt(state.tr.insertText("@", 4).insertText("x", 1), 5)).toBe(true);
  });

  it("escribir en otra parte o solo mover el cursor, no", () => {
    expect(typedAt(state.tr.insertText("z", 6), 4)).toBe(false);
    expect(typedAt(state.tr.setSelection(TextSelection.create(state.doc, 4)), 4)).toBe(false);
  });

  it("pegar, soltar o deshacer, tampoco", () => {
    for (const [key, value] of [["paste", true], ["uiEvent", "paste"], ["uiEvent", "drop"], ["history$", {}]] as const) {
      expect(typedAt(state.tr.insertText("@", 4).setMeta(key, value), 4), key).toBe(false);
    }
  });
});

const entity = (name: string, source: "project" | "series" = "project", kind: Entity["kind"] = "character"): Entity => ({
  id: name, name, source, kind, project_id: null, series_id: null, extra: {}, version: 1,
});
const names = (list: Entity[]) => list.map((e) => e.name);

describe("filtro del buscador", () => {
  const all = [entity("Mariana"), entity("Ana", "series"), entity("Ánade"), entity("Puerto Ana", "series"), entity("Bruno")];

  it("ignora mayúsculas y acentos y busca en cualquier parte del nombre", () => {
    expect(names(searchEntities(all, "ANA"))).toEqual(["Ánade", "Ana", "Mariana", "Puerto Ana"]);
    expect(names(searchEntities(all, "ána"))).toEqual(["Ánade", "Ana", "Mariana", "Puerto Ana"]);
  });

  it("primero lo que empieza igual y, dentro, el libro antes que la saga", () => {
    expect(names(searchEntities(all, ""))).toEqual(["Ánade", "Bruno", "Mariana", "Ana", "Puerto Ana"]);
  });

  it("sin coincidencias, nada", () => {
    expect(searchEntities(all, "zzz")).toEqual([]);
  });
});

const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

describe("el nodo y los nombres actuales", () => {
  it("guarda solo id y nombre, sin arroba", () => {
    expect(mentionNode({ id: "x", name: "Ana" })).toEqual({ type: "mention", attrs: { id: "x", label: "Ana" } });
  });

  it("enumera las menciones en orden, con repetidas", () => {
    const a = mentionNode({ id: "a", name: "A" });
    const b = mentionNode({ id: "b", name: "B" });
    expect(mentionedIds(doc(p(a, b), p(a)))).toEqual(["a", "b", "a"]);
  });

  it("pone el nombre actual sin tocar el original; sin cambios devuelve el mismo objeto", () => {
    const original = doc(p({ type: "text", text: "hola " }, mentionNode({ id: "ABC", name: "Ana" })));
    const renamed = withCurrentNames(original, new Map([["abc", "Ana María"]]));
    expect(renamed.content![0].content![1].attrs).toEqual({ id: "ABC", label: "Ana María" });
    expect(original.content![0].content![1].attrs).toEqual({ id: "ABC", label: "Ana" });
    expect(withCurrentNames(original, new Map([["abc", "Ana"]]))).toBe(original);
    expect(withCurrentNames(original, new Map())).toBe(original);
  });
});
