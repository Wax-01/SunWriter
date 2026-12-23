import { describe, expect, it } from "vitest";
import { moveTo, neighborsForMove } from "./reorder";

const ids = ["a", "b", "c", "d"];

describe("neighborsForMove", () => {
  it("al principio: solo hay siguiente", () => {
    expect(neighborsForMove(ids, "c", 0)).toEqual({ afterId: null, beforeId: "a" });
  });
  it("al final: solo hay anterior", () => {
    expect(neighborsForMove(ids, "b", 3)).toEqual({ afterId: "d", beforeId: null });
  });
  it("en medio, hacia abajo y hacia arriba", () => {
    expect(neighborsForMove(ids, "a", 2)).toEqual({ afterId: "c", beforeId: "d" });
    expect(neighborsForMove(ids, "d", 1)).toEqual({ afterId: "a", beforeId: "b" });
  });
  it("sin cambio, fuera de la lista o con un solo elemento no hay movimiento", () => {
    expect(neighborsForMove(ids, "b", 1)).toBeNull();
    expect(neighborsForMove(ids, "a", -1)).toBeNull();
    expect(neighborsForMove(ids, "z", 1)).toBeNull();
    expect(neighborsForMove(["a"], "a", 1)).toBeNull();
  });
});

describe("moveTo", () => {
  it("mueve sin tocar la lista original", () => {
    expect(moveTo(ids, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(ids).toEqual(["a", "b", "c", "d"]);
  });
});
