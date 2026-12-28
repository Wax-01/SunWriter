import { describe, expect, it } from "vitest";
import { typingPlan } from "./typing";

describe("ritmo de los títulos", () => {
  it("escribe cada letra en orden y termina antes de 2,5 s, sea cual sea el largo", () => {
    for (const text of ["Hola", "Un lugar tranquilo para escribir tu historia", "palabra, ".repeat(40).trim()]) {
      const { words, duration } = typingPlan(text);
      const keys = words.flat();
      expect(words.map((word) => word.map((key) => key.char).join("")).join(" ")).toBe(text);
      expect(keys.every((key, i) => i === 0 || key.at > keys[i - 1].at), text).toBe(true);
      expect(duration, text).toBeLessThanOrEqual(2500);
    }
  });
});
