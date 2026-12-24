import { describe, expect, it } from "vitest";
import type { DocNode } from "@/server/manuscript/content";
import { buildFragments, findMatches } from "../../server/search/text";
import { locateMatch } from "./locate";

const text = (value: string): DocNode => ({ type: "text", text: value });
const mention = (label: string): DocNode => ({ type: "mention", attrs: { id: "1", label } });
const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

/** La coincidencia `word` dentro del fragmento; `previous`, los fragmentos anteriores de la escena. */
const find = (d: DocNode, fragment: string, word: string, previous: string[] = []) => {
  const fragmentOf = (value: string) => {
    const start = value.indexOf(word);
    return { text: value, matches: [{ start, end: start + word.length }] };
  };
  return locateMatch(d, { text: fragment, match: fragmentOf(fragment).matches[0], previous: previous.map(fragmentOf) });
};

/** Elige el fragmento `index` de los que da el servidor para ese texto. */
const choose = (d: DocNode, content: string, query: string, index: number) => {
  const fragments = buildFragments(content, findMatches(content, query, new Map()));
  const { text: chosen, matches } = fragments[index];
  return locateMatch(d, { text: chosen, match: matches[0], previous: fragments.slice(0, index) });
};

describe("locateMatch", () => {
  it("en otro párrafo, contando los anteriores, los vacíos y los separadores", () => {
    const d = doc(p(text("Uno.")), { type: "paragraph" }, { type: "horizontalRule" }, p(text("El "), text("faro azul")));
    // 6 (párrafo) + 2 (vacío) + 1 (separador) + 1 (entrar en el párrafo) = 10
    expect(find(d, "El faro azul", "faro")).toEqual({ start: 13, end: 17 });
  });

  it("con menciones antes de la coincidencia: cada una ocupa una posición", () => {
    const d = doc(p(mention("Ana María"), text(" abrió el faro")));
    // 1 (párrafo) + 1 (mención) + 10 caracteres de " abrió el "
    expect(find(d, "Ana María abrió el faro", "faro")).toEqual({ start: 12, end: 16 });
  });

  it("con la coincidencia dentro de una mención, la abarca entera", () => {
    const d = doc(p(text("Vino "), mention("Ana María"), text(" sola")));
    expect(find(d, "Vino Ana María sola", "María")).toEqual({ start: 6, end: 7 });
    expect(find(d, "Vino Ana María sola", "María so")).toEqual({ start: 6, end: 10 });
  });

  it("con el fragmento repetido usa el orden de los resultados y, si no alcanza, el primero", () => {
    const d = doc(p(text("faro")), p(text("faro")));
    expect(find(d, "faro", "faro")).toEqual({ start: 1, end: 5 });
    expect(find(d, "faro", "faro", ["faro"])).toEqual({ start: 7, end: 11 });
    expect(find(d, "faro", "faro", ["faro", "faro"])).toEqual({ start: 1, end: 5 });
  });

  it("un fragmento anterior que ya no está se omite", () => {
    const d = doc(p(text("faro")), p(text("faro")));
    expect(find(d, "faro", "faro", ["el faro viejo", "faro"])).toEqual({ start: 7, end: 11 });
  });

  it("un fragmento a mitad de párrafo", () => {
    const d = doc(p(text("Primero una cosa y luego el faro, al final.")));
    expect(find(d, "luego el faro,", "faro")).toEqual({ start: 29, end: 33 });
  });

  it("si el texto ya no está, null", () => {
    expect(find(doc(p(text("otra cosa"))), "el faro", "faro")).toBeNull();
    expect(find(doc(p(text("el fa")), p(text("ro"))), "el faro", "faro")).toBeNull();
    expect(find(doc(), "el faro", "faro")).toBeNull();
  });

  it("un fragmento contenido en un párrafo anterior más largo no se confunde con él", () => {
    const d = doc(p(text("El faro azul brilla")), p(text("El faro")));
    expect(choose(d, "El faro azul brilla\nEl faro", "faro", 1)).toEqual({ start: 25, end: 29 });
  });

  it("con diálogos cortos, cada resultado lleva a su párrafo", () => {
    const lines = ["—¿Ana? ¿Estás ahí?", "—¿Ana?"];
    const d = doc(...lines.map((line) => p(text(line))));
    expect(choose(d, lines.join("\n"), "ana", 1)).toEqual({ start: 23, end: 26 });
  });

  it("con dos fragmentos solapados en un mismo párrafo, encuentra el segundo", () => {
    const line = `faro ${"a ".repeat(83)}faro ${"b ".repeat(60)}`;
    const [first, second] = buildFragments(line, findMatches(line, "faro", new Map()));
    expect(line.indexOf(second.text)).toBeLessThan(first.text.length); // se solapan
    const at = line.lastIndexOf("faro") + 1;
    expect(choose(doc(p(text(line))), line, "faro", 1)).toEqual({ start: at, end: at + 4 });
  });
});
