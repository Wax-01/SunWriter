import { describe, expect, it } from "vitest";
import { expand, NEW_PANEL_VIEW, opened, outsideSceneHref, parsePanelView, REVEAL_PARAM, toggle } from "./panel-view";

describe("vista del panel de la estructura", () => {
  it("empieza con todo expandido y el ojo cerrado, también si lo guardado no sirve", () => {
    for (const raw of [null, "", "no es json", "null", "3", '{"collapsed":"a","descriptions":"sí","scene":1}']) {
      expect(parsePanelView(raw)).toEqual(NEW_PANEL_VIEW);
    }
  });

  it("recupera lo guardado", () => {
    const view = { collapsed: ["a"], descriptions: true, scene: "s" };
    expect(parsePanelView(JSON.stringify(view))).toEqual(view);
  });

  it("contrae y expande un capítulo sin tocar el resto", () => {
    const one = toggle(NEW_PANEL_VIEW, "a");
    const two = toggle(one, "b");
    expect(two.collapsed).toEqual(["a", "b"]);
    expect(toggle(two, "a").collapsed).toEqual(["b"]);
    expect(expand(two, "c")).toBe(two);
  });

  it("al abrir otra escena expande su capítulo; volver a la misma lo deja como estaba", () => {
    const first = opened(toggle(NEW_PANEL_VIEW, "a"), "a", "s1");
    expect(first).toMatchObject({ collapsed: [], scene: "s1" });
    const closed = toggle(first, "a");
    expect(opened(closed, "a", "s1")).toBe(closed);
    expect(opened(closed, "a", "s2")).toMatchObject({ collapsed: [], scene: "s2" });
  });

  it("llegar desde fuera a la última escena recordada expande su capítulo", () => {
    const closed = toggle(opened(NEW_PANEL_VIEW, "a", "s1"), "a");
    expect(opened(closed, "a", "s1", true)).toMatchObject({ collapsed: [], scene: "s1" });
    const url = new URL(outsideSceneHref("es", "libro", "s1"), "https://x");
    expect(url.pathname).toBe("/es/projects/libro");
    expect(url.searchParams.get("scene")).toBe("s1");
    expect(url.searchParams.has(REVEAL_PARAM)).toBe(true);
  });
});
