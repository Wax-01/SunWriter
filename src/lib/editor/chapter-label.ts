// Cómo se llama un capítulo en pantalla y en lo exportado: el número sale del orden de los capítulos vivos, nunca se
// guarda (ADR 0022). Lo usan el navegador y el servidor, así que aquí no se importa nada.

export const CHAPTER_NUMBERINGS = ["arabic", "roman", "arabic_plain", "roman_plain", "none"] as const;
/** `none` es «título propio» y los `_plain`, solo el número («1», «I»), sin la palabra «Capítulo». En un libro, `null` es «todavía no se eligió» y se enseña como `arabic`. */
export type ChapterNumbering = (typeof CHAPTER_NUMBERINGS)[number];

export const TITLE_ALIGNS = ["left", "center", "right"] as const;
export type TitleAlign = (typeof TITLE_ALIGNS)[number];

/** Los textos en el idioma activo: `numbered` lleva `{n}`. */
export type ChapterWords = { numbered: string; untitled: string };

export const chapterWords = (dict: { numberedChapter: string; untitledChapter: string }): ChapterWords => ({
  numbered: dict.numberedChapter,
  untitled: dict.untitledChapter,
});

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"],
  [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function toRoman(n: number): string {
  let rest = n;
  let out = "";
  for (const [value, letters] of ROMAN) {
    for (; rest >= value; rest -= value) out += letters;
  }
  return out;
}

/**
 * Cómo se nombra un capítulo donde un «1» suelto no se entiende (nombres accesibles y frases): con «Capítulo». Lo
 * demás queda igual.
 */
export const spokenNumbering = (numbering: ChapterNumbering | null): ChapterNumbering | null =>
  numbering === "arabic_plain" ? "arabic" : numbering === "roman_plain" ? "roman" : numbering;

/** El número de cada capítulo, en el orden dado: los marcados «sin número» no lo tienen y no lo gastan. */
export function chapterNumbers(chapters: readonly { numbered: boolean }[]): (number | null)[] {
  let last = 0;
  return chapters.map((c) => (c.numbered ? ++last : null));
}

/** «Capítulo III», «III», «3. La llegada», el título propio o «Capítulo sin título». */
export function chapterLabel(
  { title, number }: { title: string; number: number | null },
  numbering: ChapterNumbering | null,
  words: ChapterWords,
): string {
  if (numbering === "none" || number === null) return title || words.untitled;
  const figure = numbering === "roman" || numbering === "roman_plain" ? toRoman(number) : String(number);
  if (title) return `${figure}. ${title}`;
  return numbering === "arabic_plain" || numbering === "roman_plain" ? figure : words.numbered.replace("{n}", () => figure);
}

/** El nombre de cada capítulo del libro, por id. `chapters` son los vivos, en orden. */
export function chapterLabels(
  chapters: readonly { id: string; title: string; numbered: boolean }[],
  numbering: ChapterNumbering | null,
  words: ChapterWords,
): Map<string, string> {
  const numbers = chapterNumbers(chapters);
  return new Map(chapters.map((c, i) => [c.id, chapterLabel({ title: c.title, number: numbers[i] }, numbering, words)]));
}
