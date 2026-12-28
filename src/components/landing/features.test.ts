import { describe, expect, it } from "vitest";
import { reorder } from "./features";

describe("lista de funciones de la landing", () => {
  const items = ["a", "b", "c", "d"];

  it("mueve un elemento hacia abajo o hacia arriba sin perder ninguno", () => {
    expect(reorder(items, "a", "c")).toEqual(["b", "c", "a", "d"]);
    expect(reorder(items, "d", "b")).toEqual(["a", "d", "b", "c"]);
    expect(items).toEqual(["a", "b", "c", "d"]);
  });

  it("sin destino, o soltando en el mismo sitio, no cambia nada", () => {
    expect(reorder(items, "a", undefined)).toBe(items);
    expect(reorder(items, "a", "a")).toBe(items);
    expect(reorder(items, "x", "a")).toBe(items);
  });
});
