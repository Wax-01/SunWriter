// Ritmo de un título que se «teclea»: algo irregular, con pausas entre palabras y tras la puntuación, y siempre
// dentro del tope. Es determinista: el mismo texto se escribe igual en el servidor y en el navegador.

/** Antes de la primera letra. */
const START_MS = 150;
/** Lo que se queda el cursor tras la última letra. */
const LAST_HOLD_MS = 450;
/** De la primera a la última letra, como mucho. */
const MAX_TYPING_MS = 1800;
const BEAT_MS = 60;

/** `at`: cuándo aparece la letra. `hold`: cuánto se queda el cursor detrás de ella. En milisegundos. */
export type Keystroke = { char: string; at: number; hold: number };

export function typingPlan(text: string): { words: Keystroke[][]; duration: number } {
  const words = text.split(" ").map((word) => Array.from(word));
  const beats: number[] = [];
  let beat = 0;
  words.forEach((word, w) => {
    word.forEach((char, i) => {
      if (beats.length > 0) {
        const jitter = ((char.codePointAt(0)! * 31 + beats.length * 17) % 11) / 10;
        const previous = i > 0 ? word[i - 1] : words[w - 1].at(-1);
        beat += 0.5 + jitter + (i === 0 ? 0.8 : 0) + (/[,;:.]/.test(previous ?? "") ? 2 : 0);
      }
      beats.push(beat);
    });
  });
  const step = Math.min(BEAT_MS, MAX_TYPING_MS / Math.max(beat, 1));
  const times = beats.map((b) => Math.round(START_MS + b * step));
  let n = 0;
  return {
    words: words.map((word) =>
      word.map((char) => {
        const at = times[n];
        const next = times[++n];
        return { char, at, hold: next === undefined ? LAST_HOLD_MS : next - at };
      }),
    ),
    duration: (times.at(-1) ?? 0) + LAST_HOLD_MS,
  };
}
