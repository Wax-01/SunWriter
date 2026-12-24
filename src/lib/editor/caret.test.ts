import { describe, expect, it } from "vitest";
import { caretPosition, positionOffset } from "./caret";

describe("positionOffset", () => {
  it("cada mención ocupa una sola posición, mida lo que mida su nombre", () => {
    expect(positionOffset(10, [])).toBe(10);
    expect(positionOffset(10, [3])).toBe(8);
    expect(positionOffset(20, [3, 7])).toBe(12);
  });
});

// Tamaños de ProseMirror: un párrafo ocupa su texto más 2; un separador, 1.
const paragraph = (length: number) => ({ nodeSize: length + 2, content: { size: length } });
const separator = { nodeSize: 1, content: { size: 0 } };
const docOf = (...blocks: { nodeSize: number; content: { size: number } }[]) => ({
  childCount: blocks.length,
  child: (index: number) => blocks[index],
});

describe("caretPosition", () => {
  const doc = docOf(paragraph(5), separator, paragraph(3));

  it("cuenta los bloques anteriores", () => {
    expect(caretPosition(doc, { block: 0, offset: 2 })).toBe(3);
    expect(caretPosition(doc, { block: 2, offset: 3 })).toBe(12);
  });

  it("no se sale del párrafo si el texto es más corto que el mostrado", () => {
    expect(caretPosition(doc, { block: 0, offset: 99 })).toBe(6);
  });

  it("va al final si el bloque ya no existe", () => {
    expect(caretPosition(doc, { block: 7, offset: 0 })).toBe("end");
    expect(caretPosition(doc, "start")).toBe("start");
  });
});
