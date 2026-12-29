import { describe, expect, it } from "vitest";
import {
  countWords, docToText, extractMentionIds, InvalidDocumentError, MAX_DEPTH, mentionNames, validateDoc, type DocNode,
} from "./content";

const p = (...content: DocNode[]): DocNode => ({ type: "paragraph", content });
const t = (text: string, marks?: DocNode["marks"]): DocNode => ({ type: "text", text, ...(marks ? { marks } : {}) });

describe("validateDoc", () => {
  it("acepta un documento típico de TipTap", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [t("Capítulo")] },
        p(t("Hola "), t("mundo", [{ type: "bold" }])),
        { type: "paragraph" },
      ],
    };
    expect(validateDoc(doc)).toBe(doc);
  });

  it("rechaza raíces y nodos mal formados", () => {
    for (const bad of [null, [], { type: "paragraph" }, { type: "doc", content: "x" },
      { type: "doc", content: [{ type: "" }] }, { type: "doc", content: [{ type: "p", text: 5 }] },
      { type: "doc", content: [{ type: "p", marks: [{}] }] }, { type: "doc", content: [{ type: "p", onclick: "x" }] }]) {
      expect(() => validateDoc(bad)).toThrow(InvalidDocumentError);
    }
  });

  it("rechaza un anidamiento excesivo sin desbordar la pila", () => {
    let node: DocNode = t("fondo");
    for (let i = 0; i < 100_000; i++) node = { type: "blockquote", content: [node] };
    expect(() => validateDoc({ type: "doc", content: [node] })).toThrow(`${MAX_DEPTH} niveles`);
  });
});

describe("docToText y countWords", () => {
  it("separa bloques, une las marcas y respeta los saltos de línea", () => {
    const doc: DocNode = {
      type: "doc",
      content: [
        p(t("Era una "), t("noche", [{ type: "italic" }]), t(" oscura.")),
        { type: "blockquote", content: [p(t("Cita"), { type: "hardBreak" }, t("segunda línea"))] },
        { type: "paragraph" },
      ],
    };
    expect(docToText(doc)).toBe("Era una noche oscura.\nCita\nsegunda línea");
  });

  it("las menciones aportan el nombre, sin @", () => {
    const doc: DocNode = {
      type: "doc",
      content: [p(t("Entonces "), { type: "mention", attrs: { id: "x", label: "Ana" } }, t(" abrió la puerta."))],
    };
    expect(docToText(doc)).toBe("Entonces Ana abrió la puerta.");
  });

  it("con resolución de nombres manda el actual; una ficha desconocida conserva su label", () => {
    const m = (id: unknown, label: string): DocNode => ({ type: "mention", attrs: { id, label } });
    const doc: DocNode = {
      type: "doc",
      content: [p(m("ABC", "Ana"), t(" y "), m("otra", "Eva"), t(" y "), m(5, "Luz"))],
    };
    expect(docToText(doc, mentionNames(new Map([["abc", "Berta"]])))).toBe("Berta y Eva y Luz");
    expect(docToText(doc)).toBe("Ana y Eva y Luz");
  });

  it("cuenta palabras con tildes y signos de puntuación del español", () => {
    expect(countWords("¿Quién está ahí? —preguntó Ana.\n  Nadie respondió.")).toBe(7);
    expect(countWords("   ")).toBe(0);
  });

  it("solo cuenta como palabra lo que tenga alguna letra o cifra", () => {
    expect(countWords("— Hola")).toBe(1);
    expect(countWords("—Hola")).toBe(1);
    expect(countWords("¿ ? ... * * * « »")).toBe(0);
    expect(countWords("é ñ 1990 Ⅻ")).toBe(4);
    expect(countWords("½ ²")).toBe(0);
  });
});

describe("extractMentionIds", () => {
  const A = "11111111-1111-4111-8111-111111111111";
  const B = "22222222-2222-4222-8222-222222222222";
  const C = "33333333-3333-4333-8333-333333333333";
  const m = (id: unknown, label = "X"): DocNode => ({ type: "mention", attrs: { id, label } });
  const doc = (...content: DocNode[]): DocNode => ({ type: "doc", content });

  it("encuentra menciones anidadas en varios niveles, en orden de aparición", () => {
    const d = doc(
      p(t("Hola "), m(A)),
      { type: "bulletList", content: [{ type: "listItem", content: [p(m(B))] }] },
      { type: "blockquote", content: [p(t("cita "), m(C))] },
    );
    expect(extractMentionIds(d)).toEqual({ ids: [A, B, C], ignored: [] });
  });

  it("las repetidas cuentan una vez", () => {
    expect(extractMentionIds(doc(p(m(A), m(B), m(A))))).toEqual({ ids: [A, B], ignored: [] });
  });

  it("sin attrs, sin id o con id que no es string: ni en ids ni en ignored", () => {
    const d = doc(p({ type: "mention" }, { type: "mention", attrs: {} }, m(5), m({ a: 1 }), m(null), m(undefined)));
    expect(extractMentionIds(d)).toEqual({ ids: [], ignored: [] });
  });

  it("un id string que no es UUID va a ignored, sin repetir", () => {
    expect(extractMentionIds(doc(p(m("hola"), m(A), m("hola"), m(""))))).toEqual({ ids: [A], ignored: ["hola", ""] });
  });

  it("los nodos que no son mention no cuentan aunque tengan attrs.id", () => {
    const d = doc({ type: "paragraph", attrs: { id: A } }, { type: "image", attrs: { id: B } });
    expect(extractMentionIds(d)).toEqual({ ids: [], ignored: [] });
  });

  it("normaliza a minúsculas y deduplica con su versión en minúsculas", () => {
    const lower = "abcdef12-abcd-4bcd-8bcd-abcdef123456";
    const upper = lower.toUpperCase();
    expect(extractMentionIds(doc(p(m(upper), m(lower))))).toEqual({ ids: [lower], ignored: [] });
  });

  it("no desborda la pila con anidamiento profundo", () => {
    let node: DocNode = m(A);
    for (let i = 0; i < 100_000; i++) node = { type: "blockquote", content: [node] };
    expect(extractMentionIds(node).ids).toEqual([A]);
  });
});
