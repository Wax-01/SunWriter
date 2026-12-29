// Pegar varios campos en la plantilla: separar el texto en nombres y decidir cuáles se pueden agregar. Sin navegador.
import { MAX_FIELDS, MAX_LABEL, type DraftField } from "./template-draft";

export type PasteRejection = "tooLong" | "duplicate" | "limit";
export type PasteResult = { accepted: string[]; rejected: { name: string; reason: PasteRejection }[] };

// Saltos de línea de Windows, Unix y Mac antiguo, el salto manual de Word (\v), el de página y los de Unicode.
const LINE_BREAK = /\r\n|[\r\n\v\f\u2028\u2029]/;
// Los símbolos de viñeta se quitan aunque vayan pegados al nombre (\ue000-\uf8ff: las de las fuentes de Word).
const BULLET = /^[•‣◦▪▫●○■□➢➤◆◇✓✔·∙⁃\ue000-\uf8ff]/;
// El guion y el asterisco, solo si van sueltos: «-5 grados» conserva el signo.
const DASH_BULLET = /^[-*+–—](?=\s|$)/;
// Numeración: con punto, solo si hay aire detrás («3.5 metros» y «1.Edad» se conservan); «1)Edad» no es ambiguo.
const NUMBERING = /^(?:(?:\d+[.)])+(?=\s|$)|\d+\))/;
const FINAL_COLON = /[:：]$/;

function clean(piece: string): string {
  let name = piece.trim();
  let before: string;
  do {
    before = name;
    name = name.replace(BULLET, "").replace(DASH_BULLET, "").replace(NUMBERING, "").replace(FINAL_COLON, "").trim();
  } while (name !== before);
  return name;
}

/**
 * Los nombres que hay en el texto, ya limpios. Las líneas y los tabuladores separan siempre; las comas, solo si hay una
 * única línea con texto y sin tabuladores. `commas: false` las respeta también en ese caso.
 */
export function splitNames(text: string, { commas = true }: { commas?: boolean } = {}): string[] {
  const lines = text.split(LINE_BREAK).filter((line) => line.trim());
  const byComma = commas && lines.length === 1 && !lines[0].trim().includes("\t");
  return lines
    // En el segundo nivel de una lista, Word copia la viñeta como una «o» y un tabulador.
    .flatMap((line) => line.replace(/^\s*o\t/, "").split(byComma ? "," : "\t"))
    .map(clean)
    .filter(Boolean);
}

/** Reparte los nombres entre los que caben en la lista y los que no. Los rechazados no gastan cupo. */
export function classifyNames(names: readonly string[], fields: readonly Pick<DraftField, "label">[]): PasteResult {
  const seen = new Set(fields.map((f) => f.label.trim().toLowerCase()));
  const result: PasteResult = { accepted: [], rejected: [] };
  for (const name of names) {
    const reason =
      name.length > MAX_LABEL ? "tooLong"
      : seen.has(name.toLowerCase()) ? "duplicate"
      : fields.length + result.accepted.length >= MAX_FIELDS ? "limit"
      : null;
    seen.add(name.toLowerCase());
    if (reason) result.rejected.push({ name, reason });
    else result.accepted.push(name);
  }
  return result;
}

/** Los nombres que la ficha ya trae como campo básico. */
export function basicMatches(names: readonly string[], basic: readonly string[]): string[] {
  const known = new Set(basic.map((label) => label.toLowerCase()));
  return names.filter((name) => known.has(name.toLowerCase()));
}
