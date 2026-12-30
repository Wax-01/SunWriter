import { describe, expect, it } from "vitest";
import { EDGE_REACH, nearEdge } from "./panel-edge";

const box = { left: 100, right: 900 };

describe("nearEdge", () => {
  it("cerca del borde izquierdo y del derecho", () => {
    expect(nearEdge(110, box)).toBe("left");
    expect(nearEdge(890, box)).toBe("right");
  });

  it("en el centro, ninguno", () => {
    expect(nearEdge(500, box)).toBeNull();
  });

  it("el límite cuenta como cerca y un píxel más ya no", () => {
    expect(nearEdge(100 + EDGE_REACH, box)).toBe("left");
    expect(nearEdge(101 + EDGE_REACH, box)).toBeNull();
    expect(nearEdge(900 - EDGE_REACH, box)).toBe("right");
    expect(nearEdge(899 - EDGE_REACH, box)).toBeNull();
    expect(nearEdge(100, box)).toBe("left");
    expect(nearEdge(900, box)).toBe("right");
  });

  it("fuera de la caja, ninguno", () => {
    expect(nearEdge(99, box)).toBeNull();
    expect(nearEdge(901, box)).toBeNull();
  });

  it("en una caja estrecha gana el borde más cercano", () => {
    expect(nearEdge(20, { left: 0, right: 60 })).toBe("left");
    expect(nearEdge(40, { left: 0, right: 60 })).toBe("right");
  });
});
