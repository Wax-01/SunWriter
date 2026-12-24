import { describe, expect, it } from "vitest";
import { createHighlight, isHighlighted, toggleAllHighlight, toggleEntityHighlight } from "./mention-highlight";

const listed = ["a", "b", "c"];
const on = (highlight: ReturnType<typeof createHighlight>) => listed.filter((id) => isHighlighted(highlight, id));

describe("resaltado de menciones", () => {
  it("se activa y se apaga una ficha sin tocar las demás", () => {
    const one = toggleEntityHighlight(createHighlight(false), "a", listed);
    expect(on(one)).toEqual(["a"]);
    const two = toggleEntityHighlight(one, "b", listed);
    expect(on(two)).toEqual(["a", "b"]);
    expect(on(toggleEntityHighlight(two, "a", listed))).toEqual(["b"]);
  });

  it("con «todas», todas están activadas, también una ficha creada después", () => {
    const all = createHighlight(true);
    expect(on(all)).toEqual(listed);
    expect(isHighlighted(all, "nueva")).toBe(true);
  });

  it("apagar una con «todas» apaga «todas» y deja las demás", () => {
    const next = toggleEntityHighlight(createHighlight(true), "b", listed);
    expect(next.all).toBe(false);
    expect(on(next)).toEqual(["a", "c"]);
    expect(isHighlighted(next, "nueva")).toBe(false);
  });

  it("activarlas una por una no enciende «todas»", () => {
    const every = listed.reduce((h, id) => toggleEntityHighlight(h, id, listed), createHighlight(false));
    expect(on(every)).toEqual(listed);
    expect(every.all).toBe(false);
  });

  it("apagar «todas» las apaga todas; encenderlo las activa", () => {
    expect(on(toggleAllHighlight(createHighlight(true)))).toEqual([]);
    const one = toggleEntityHighlight(createHighlight(false), "a", listed);
    const all = toggleAllHighlight(one);
    expect(all.all).toBe(true);
    expect(on(toggleAllHighlight(all))).toEqual([]);
  });

  it("los ids no distinguen mayúsculas", () => {
    const one = toggleEntityHighlight(createHighlight(false), "ABC", []);
    expect(isHighlighted(one, "abc")).toBe(true);
    expect(isHighlighted(toggleEntityHighlight(one, "Abc", []), "abc")).toBe(false);
    expect(isHighlighted(toggleEntityHighlight(createHighlight(true), "A", ["A", "B"]), "b")).toBe(true);
  });
});
