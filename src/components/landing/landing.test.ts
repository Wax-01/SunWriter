import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(fileURLToPath(new URL("./landing.css", import.meta.url)), "utf8")
  .replace(/\r\n/g, "\n")
  .replace(/\/\*[\s\S]*?\*\//g, "");

type Rule = { selectors: string[]; tokens: Record<string, string> };

/** Las reglas de `source` que definen tokens de color, sin las anidadas en otros bloques. */
function colorRules(source: string): Rule[] {
  return [...source.matchAll(/([^{};]+)\{([^{}]*)\}/g)]
    .map(([, selector, body]) => ({
      selectors: selector.split(",").map((part) => part.trim()),
      tokens: Object.fromEntries([...body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-f]{6});/g)].map(([, k, v]) => [k, v])),
    }))
    .filter(({ tokens }) => Object.keys(tokens).length > 0);
}

/** El contenido del primer bloque `opening` que define colores. */
function block(opening: string): string {
  for (let start = css.indexOf(opening); start >= 0; start = css.indexOf(opening, start + 1)) {
    let end = start + opening.length;
    for (let depth = 1; depth > 0; end++) depth += css[end] === "{" ? 1 : css[end] === "}" ? -1 : 0;
    const body = css.slice(start + opening.length, end - 1);
    if (body.includes("--surface:")) return body;
  }
  throw new Error(`No hay colores en ${opening}`);
}

const dark = colorRules(block(':root[data-theme="dark"] {'));
const system = colorRules(block(":root:not([data-theme]) {"));
const light = colorRules(css.slice(0, css.indexOf(':root[data-theme="dark"] {')));

const areas: Record<string, string[]> = {
  morning: [".moment.landing-day", ".moment.moment-morning"],
  afternoon: [".moment.landing-day", ".moment.moment-afternoon"],
  evening: [".moment.landing-day", ".moment.moment-evening"],
  night: [".moment.landing-night", ".moment.moment-night"],
  bar: [".landing.landing-bar"],
  footer: [".landing.landing-footer"],
};

const resolve = (rules: Rule[], area: string): Record<string, string> =>
  Object.assign({}, ...rules.filter((r) => r.selectors.some((s) => areas[area].includes(s))).map((r) => r.tokens));

function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = [1, 3, 5]
      .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

// [encima, mínimo, debajo...]
const pairs: [string, number, ...string[]][] = [
  ["text", 4.5, "surface", "sheet"],
  ["text-muted", 4.5, "surface", "sheet"],
  ["title", 4.5, "surface"],
  ["accent", 4.5, "surface", "sheet"],
  ["accent-hover", 4.5, "surface", "sheet"],
  ["on-accent", 4.5, "accent", "accent-hover", "accent-active"],
  ["error", 4.5, "surface", "error-surface"],
  ["disabled-text", 4.5, "disabled-surface"],
  ["border", 3, "surface", "sheet"],
  ["focus", 3, "surface", "sheet"],
];

describe("colores de la landing", () => {
  it("los dos bloques oscuros son iguales", () => {
    expect(dark.length).toBeGreaterThan(0);
    expect(system).toEqual(dark);
  });

  it.each(Object.keys(areas).flatMap((a) => [[a, "claro", light] as const, [a, "oscuro", dark] as const]))(
    "%s, %s: texto ≥ 4,5:1 y controles ≥ 3:1",
    (area, _, rules) => {
      const tokens = resolve(rules, area);
      const low = pairs.flatMap(([over, min, ...under]) =>
        under.flatMap((name) => {
          const [a, b] = [tokens[`--${over}`], tokens[`--${name}`]];
          if (!a || !b) return [`falta ${over} o ${name}`];
          const ratio = contrast(a, b);
          return ratio < min ? [`${over}/${name} ${ratio.toFixed(2)} < ${min}`] : [];
        }),
      );
      expect(low).toEqual([]);
    },
  );
});
