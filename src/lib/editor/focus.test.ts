import { describe, expect, it } from "vitest";
import { mayTakeFocus } from "./focus";

const body = "body";
const row = { contains: (node: string) => node === "menú de la fila" };

describe("mayTakeFocus", () => {
  it("sí cuando el foco no está en ninguna parte", () => {
    expect(mayTakeFocus<string>(null, body)).toBe(true);
    expect(mayTakeFocus<string>(body, body, row)).toBe(true);
  });

  it("sí cuando sigue en el lugar desde el que se pidió o que se quita", () => {
    expect(mayTakeFocus("menú de la fila", body, row)).toBe(true);
  });

  it("no cuando la persona está en otro sitio", () => {
    expect(mayTakeFocus("hoja", body, row)).toBe(false);
    expect(mayTakeFocus("hoja", body, null)).toBe(false); // la fila ya no existe
    expect(mayTakeFocus("otra fila", body)).toBe(false);
  });
});
