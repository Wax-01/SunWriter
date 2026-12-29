import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill, formatNumber } from "@/i18n/format";
import type { WordScope } from "@/lib/editor/book-stats";

type WordCounterProps = {
  words: number;
  scope: WordScope;
  /** Hay un capítulo actual al que pasar. */
  canToggle: boolean;
  lang: Locale;
  dict: Dictionary["editor"];
  onToggle: () => void;
};

/** El contador de la barra: dice si enseña el libro o el capítulo, y al pulsarlo cambia. */
export function WordCounter({ words, scope, canToggle, lang, dict: t, onToggle }: WordCounterProps) {
  const n = formatNumber(words, lang);
  const text = words === 1 ? t.wordsOne : fill(t.wordsOther, { n });
  const action = scope === "book" ? t.counter.showChapter : t.counter.showBook;
  return (
    <button
      type="button"
      onClick={onToggle}
      disabled={!canToggle}
      title={canToggle ? action : undefined}
      className="inline-flex min-h-9 shrink-0 items-center rounded-control px-1 text-sm font-semibold whitespace-nowrap enabled:hover:bg-sheet enabled:active:bg-divider disabled:cursor-default sm:px-2"
    >
      {/* En estrecho solo el número y la vista, sin «palabras»; el lector de pantalla recibe la frase entera. */}
      <span aria-hidden="true" className="sm:hidden">
        {n} · {scope === "book" ? t.counter.book : t.counter.chapterShort}
      </span>
      <span className="sr-only sm:not-sr-only">
        {text} · {scope === "book" ? t.counter.book : t.counter.chapter}
      </span>
    </button>
  );
}
