// Los textos de un libro que se escribe sin escenas: el diccionario de siempre con las variantes de
// `withoutScenes` puestas encima. Así los componentes siguen leyendo las mismas claves (ADR 0023).
import type { Dictionary } from "./dictionaries/es";

type Texts = { [key: string]: string | Texts };

/** `base` con lo que `variants` cambia, sin tocar ninguno de los dos. */
function overlay<T>(base: T, variants: Texts): T {
  const result = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(variants)) {
    result[key] = typeof value === "string" ? value : overlay(result[key], value);
  }
  return result as T;
}

type Source = Pick<Dictionary, "editor" | "errors" | "withoutScenes">;

export function withoutScenesTexts({ editor, errors, withoutScenes }: Source): Pick<Dictionary, "editor" | "errors"> {
  return { editor: overlay(editor, withoutScenes.editor), errors: overlay(errors, withoutScenes.errors) };
}
