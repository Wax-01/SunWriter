import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { foundByLabel } from "./found-by";

describe.each([
  ["es", es],
  ["en", en],
])("foundByLabel (%s)", (_lang, { entities }) => {
  it("distingue la mención, el texto escrito a mano y las dos", () => {
    expect(foundByLabel(["mention"], entities)).toBe(entities.foundByMention);
    expect(foundByLabel(["text"], entities)).toBe(entities.foundByText);
    expect(foundByLabel(["mention", "text"], entities)).toBe(entities.foundByBoth);
  });
});
