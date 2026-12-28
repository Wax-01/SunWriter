import { describe, expect, it } from "vitest";
import { dashLength, EM_DASH } from "./dash";

/** Teclea `typed` carácter a carácter aplicando la conversión, como la hoja. */
const type = (typed: string) =>
  [...typed].reduce((text, char) => {
    const next = text + char;
    const n = dashLength(next);
    return n ? next.slice(0, -n) + EM_DASH : next;
  }, "");

describe("guion a raya", () => {
  it("al empezar el párrafo y tras un espacio", () => {
    expect(type("-Hola")).toBe("—Hola");
    expect(type("Dijo -y se fue")).toBe("Dijo —y se fue");
    expect(type("Dijo\u00a0-")).toBe("Dijo\u00a0—");
  });

  it("`--` en cualquier sitio", () => {
    expect(type("dijo--.")).toBe("dijo—.");
    expect(type("Ven --dijo--.")).toBe("Ven —dijo—.");
  });

  it("no toca palabras compuestas ni rangos, ni otros caracteres", () => {
    for (const value of ["franco-alemán", "1990-1995", "¿-", "a +", "-x"]) {
      expect(dashLength(value), value).toBe(0);
    }
    expect(type("franco-alemán, 1990-1995")).toBe("franco-alemán, 1990-1995");
  });

  it("`---` o un guion tras la raya dejan una sola", () => {
    expect(type("---")).toBe("—");
    expect(type("a---")).toBe("a—");
    expect(type("--")).toBe("—");
    expect(dashLength("—-")).toBe(2);
  });
});
