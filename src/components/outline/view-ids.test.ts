import { describe, expect, it } from "vitest";
import { en } from "../../i18n/dictionaries/en";
import { es } from "../../i18n/dictionaries/es";
import { OUTLINE_VIEWS, resolveView } from "./view-ids";

describe("vistas de la escaleta", () => {
  it("abre la pedida y, si no existe, la primera", () => {
    expect(resolveView("list")).toBe("list");
    for (const value of [undefined, null, "", "corcho"]) expect(resolveView(value)).toBe(OUTLINE_VIEWS[0]);
  });

  it("cada vista tiene nombre en los dos idiomas", () => {
    for (const dict of [es, en]) expect(Object.keys(dict.outline.views)).toEqual([...OUTLINE_VIEWS]);
  });
});
