import { afterEach, describe, expect, it } from "vitest";
import { keepTargetFor, requestTarget, takeTarget } from "./target";

const target = { sceneId: "a", text: "faro", match: { start: 0, end: 4 }, previous: [] };

afterEach(() => requestTarget(null));

describe("destino del salto", () => {
  it("se usa una sola vez y solo en su escena", () => {
    requestTarget(target);
    expect(takeTarget("b")).toBeNull();
    expect(takeTarget("a")).toEqual(target);
    expect(takeTarget("a")).toBeNull();
  });

  it("se descarta al pasar a otra escena o al pedir ninguno", () => {
    requestTarget(target);
    keepTargetFor("a");
    keepTargetFor("b");
    expect(takeTarget("a")).toBeNull();
    requestTarget(target);
    requestTarget(null);
    expect(takeTarget("a")).toBeNull();
  });
});
