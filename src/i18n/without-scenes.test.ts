import { describe, expect, it } from "vitest";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { withoutScenesTexts } from "./without-scenes";

/** Rutas "a.b.c" de todas las cadenas de un objeto anidado. */
function leaves(obj: unknown, prefix = ""): [path: string, value: string][] {
  if (typeof obj === "string") return [[prefix, obj]];
  return Object.entries(obj as object).flatMap(([k, v]) => leaves(v, prefix ? `${prefix}.${k}` : k));
}

/** Los únicos que pueden nombrar las escenas: son el nombre del propio ajuste y lo que explica para qué sirve. */
const ALLOWED = new Set([
  "editor.modeSetting.label",
  "editor.modeSetting.hint",
  "editor.welcome.writeWithout",
]);

describe.each([
  ["es", es, /escena/i],
  ["en", en, /scene/i],
])("textos sin escenas (%s)", (_name, dict, word) => {
  const texts = withoutScenesTexts(dict);

  it("ningún texto del editor ni del manuscrito nombra las escenas", () => {
    const named = leaves({ editor: texts.editor, errors: texts.errors })
      .filter(([path, value]) => word.test(value) && !ALLOWED.has(path));
    expect(named).toEqual([]);
  });

  it("las variantes solo cambian claves que ya existen", () => {
    const known = new Set(leaves({ editor: dict.editor, errors: dict.errors, library: dict.library }).map(([p]) => p));
    for (const [path] of leaves(dict.withoutScenes)) expect(known.has(path), path).toBe(true);
  });

  it("no toca el diccionario original y conserva lo que no cambia", () => {
    expect(dict.editor.structure.newScene).toMatch(word);
    expect(texts.editor.structure.newChapter).toBe(dict.editor.structure.newChapter);
    expect(texts.errors.api).toEqual(dict.errors.api);
  });
});
