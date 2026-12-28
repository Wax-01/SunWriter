import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { palettes, type Palette } from "../lib/palette";

const css = readFileSync(fileURLToPath(new URL("./globals.css", import.meta.url)), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

/** Los tokens (`--x: valor`) de la regla cuyo selector es exactamente `selector`. */
function tokens(selector: string): Record<string, string> {
  const rules = [...css.matchAll(/([^{};]+)\{([^{}]*)\}/g)].filter(
    ([, found]) => found.trim().replace(/\s+/g, " ") === selector,
  );
  const colors = rules.find(([, , body]) => body.includes("color-scheme"));
  expect(colors, selector).toBeDefined();
  return Object.fromEntries([...colors![2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map(([, k, v]) => [k, v.trim()]));
}

/** Cada estilo admite además el selector de su muestra, para no repetir valores. */
const byAttribute = (palette: Palette) => ({
  light: tokens(`:root[data-palette="${palette}"], [data-swatch="${palette}"]`),
  dark: tokens(`:root[data-palette="${palette}"][data-theme="dark"], :root[data-theme="dark"] [data-swatch="${palette}"]`),
  system: tokens(`:root[data-palette="${palette}"]:not([data-theme]), :root:not([data-theme]) [data-swatch="${palette}"]`),
});

const styles: Record<Palette, ReturnType<typeof byAttribute>> = {
  // El inicial no lleva atributo.
  neutral: {
    light: tokens(':root, [data-swatch="neutral"]'),
    dark: tokens(':root[data-theme="dark"], :root[data-theme="dark"] [data-swatch="neutral"]'),
    system: tokens(':root:not([data-theme]), :root:not([data-theme]) [data-swatch="neutral"]'),
  },
  // Jardín es además el de la landing.
  garden: {
    light: tokens(':root[data-palette="garden"], .landing-day, [data-swatch="garden"]'),
    dark: tokens(
      ':root[data-palette="garden"][data-theme="dark"], :root[data-theme="dark"] .landing-day, .landing-night, :root[data-theme="dark"] [data-swatch="garden"]',
    ),
    system: tokens(
      ':root[data-palette="garden"]:not([data-theme]), :root:not([data-theme]) .landing-day, :root:not([data-theme]) [data-swatch="garden"]',
    ),
  },
  sunflower: byAttribute("sunflower"),
  lighthouse: byAttribute("lighthouse"),
  sunset: byAttribute("sunset"),
};

/** Contraste WCAG entre dos tokens de un bloque (resuelve `var(--x)`). */
function contrast(block: Record<string, string>, a: string, b: string): number {
  const luminance = (name: string): number => {
    const value = block[`--${name}`];
    const alias = /^var\(--([\w-]+)\)$/.exec(value);
    if (alias) return luminance(alias[1]);
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [dark, light] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

// Los pares que usa la interfaz: [encima, debajo...].
const textPairs: [string, ...string[]][] = [
  ["text", "surface", "sheet", "desk", "divider", "selected", "mention-surface", "error-surface", "success-surface"],
  ["text-muted", "surface", "sheet", "selected"],
  ["accent", "surface", "sheet"],
  ["accent-hover", "surface", "sheet"],
  ["on-accent", "accent", "accent-hover", "accent-active"],
  ["error", "surface", "sheet", "error-surface"],
  ["success", "sheet", "success-surface"],
  ["disabled-text", "disabled-surface", "sheet"],
  ["selection-text", "selection"],
];
const controlPairs: [string, ...string[]][] = [
  ["border", "surface", "sheet"],
  ["focus", "surface", "sheet", "desk"],
  ["caret", "sheet", "mention-surface"],
];

describe("tokens de los estilos", () => {
  it.each(Object.entries(styles))("%s: los dos bloques oscuros son iguales", (_, style) => {
    expect(style.system).toEqual(style.dark);
  });

  it("todos los estilos definen los mismos tokens en claro y en oscuro", () => {
    const names = Object.keys(styles.neutral.light).sort();
    expect(names.length).toBeGreaterThan(0);
    for (const style of Object.values(styles)) {
      for (const block of Object.values(style)) expect(Object.keys(block).sort()).toEqual(names);
    }
  });

  it("el bloque de Neutra va antes que los demás: su oscuro pesa lo mismo que el claro de otro estilo", () => {
    const first = css.indexOf(':root, [data-swatch="neutral"]'.replace(", ", ",\n"));
    expect(first).toBeGreaterThanOrEqual(0);
    for (const palette of palettes.filter((p) => p !== "neutral")) {
      expect(css.indexOf(`:root[data-palette="${palette}"]`), palette).toBeGreaterThan(css.indexOf(":root:not([data-theme]),"));
    }
  });

  it.each(palettes.flatMap((p) => [[p, "light"] as const, [p, "dark"] as const]))(
    "%s, %s: texto ≥ 4,5:1 y controles ≥ 3:1",
    (palette, mode) => {
      const low = [[textPairs, 4.5] as const, [controlPairs, 3] as const].flatMap(([pairs, min]) =>
        pairs.flatMap(([over, ...under]) =>
          under
            .map((name) => ({ pair: `${over}/${name}`, ratio: contrast(styles[palette][mode], over, name) }))
            .filter(({ ratio }) => ratio < min)
            .map(({ pair, ratio }) => `${pair} ${ratio.toFixed(2)} < ${min}`),
        ),
      );
      expect(low).toEqual([]);
    },
  );
});
