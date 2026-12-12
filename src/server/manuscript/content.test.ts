import { describe, expect, it } from "vitest";
import { countWords, docToText, InvalidDocumentError, MAX_DEPTH, validateDoc, type DocNode } from "./content";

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

  it("cuenta palabras con tildes y signos de puntuación del español", () => {
    expect(countWords("¿Quién está ahí? —preguntó Ana.\n  Nadie respondió.")).toBe(7);
    expect(countWords("   ")).toBe(0);
  });
});
