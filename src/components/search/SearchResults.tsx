"use client";

import { useRef, useState, type KeyboardEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { chapterLabel, chapterWords, spokenNumbering } from "@/lib/editor/chapter-label";
import { ChapterName } from "../ChapterName";
import type { SearchBook, SearchScene } from "@/lib/search/client";
import { chapterHits, splitFragment } from "@/lib/search/results";
import type { JumpTarget } from "@/lib/search/target";

export type OpenResult = (bookId: string, sceneId: string, target: JumpTarget | null) => void;

type Props = {
  books: SearchBook[];
  /** En la saga se dice de qué libro es cada grupo. */
  showBooks: boolean;
  dict: Dictionary["editor"];
  onOpen: OpenResult;
  /** Flecha arriba en el primero: vuelve al campo. */
  onLeaveTop: () => void;
};

const targetOf = (scene: SearchScene, index: number): JumpTarget | null => {
  const fragment = scene.fragments[index];
  const match = fragment?.matches[0];
  if (!match) return null;
  return { sceneId: scene.id, text: fragment.text, match, previous: scene.fragments.slice(0, index) };
};

export const firstResultSelector = '[data-result][tabindex="0"]';

// Cada fragmento es un botón. Toda la lista es una sola parada de Tab y dentro se recorre con las flechas.
export function SearchResults({ books, showBooks, dict, onOpen, onLeaveTop }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string | null>(null);
  const t = dict.search;

  const keys = books.flatMap((b) =>
    b.chapters.flatMap((c) => c.scenes.flatMap((s) => Array.from({ length: Math.max(1, s.fragments.length) }, (_, i) => `${s.id}:${i}`))),
  );
  const current = active && keys.includes(active) ? active : keys[0];

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    const items = [...root.current!.querySelectorAll<HTMLElement>("[data-result]")];
    const at = items.indexOf(event.target as HTMLElement);
    if (at === -1) return;
    const next =
      event.key === "ArrowDown" ? Math.min(at + 1, items.length - 1)
      : event.key === "ArrowUp" ? at - 1
      : event.key === "Home" ? 0
      : event.key === "End" ? items.length - 1
      : null;
    if (next === null) return;
    event.preventDefault();
    if (next < 0) onLeaveTop();
    else items[next].focus();
  }

  const matches = (n: number) => (n === 1 ? t.matchesOne : fill(t.matchesOther, { n }));

  /** `fallback`: lo que se lee si la coincidencia no trae fragmento. */
  const item = (bookId: string, scene: SearchScene, index: number, fallback: string) => {
    const key = `${scene.id}:${index}`;
    const fragment = scene.fragments[index];
    return (
      <li key={key}>
        <button
          type="button"
          data-result
          data-scene={scene.id}
          tabIndex={key === current ? 0 : -1}
          onFocus={() => setActive(key)}
          onClick={() => onOpen(bookId, scene.id, targetOf(scene, index))}
          className="block min-h-9 w-full rounded-control px-2 py-1.5 text-left text-sm break-words hover:bg-sheet active:bg-divider"
        >
          {fragment
            ? splitFragment(fragment).map((part, i) =>
                part.match ? (
                  <mark key={i} className="rounded-sm bg-(--selection) text-(--selection-text)">
                    {part.text}
                  </mark>
                ) : (
                  <span key={i}>{part.text}</span>
                ),
              )
            : fallback}
        </button>
      </li>
    );
  };

  return (
    <div ref={root} role="group" aria-label={t.results} onKeyDown={onKeyDown} className="flex flex-col gap-4">
      {books.map((book) => (
        <div key={book.id} className="flex flex-col gap-3">
          {showBooks && <h3 className="text-base font-semibold break-words">{book.title}</h3>}
          {book.chapters.map((chapter) => {
            const name = chapterLabel(chapter, chapter.numbering, chapterWords(dict.structure));
            const spoken = chapterLabel(chapter, spokenNumbering(chapter.numbering), chapterWords(dict.structure));
            const heading = (
              <h4 className="text-sm font-semibold break-words text-text-muted">
                <ChapterName shown={name} spoken={spoken} />
              </h4>
            );
            // Sin escenas, las partes de un capítulo salen juntas y sin títulos (ADR 0023).
            if (book.withoutScenes) {
              const { matchCount, hits } = chapterHits(chapter);
              return (
                <div key={chapter.id} className="flex flex-col gap-1">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-2 px-2 text-sm">
                    {heading}
                    <span className="text-text-muted">{matches(matchCount)}</span>
                  </div>
                  <ul>{hits.map(({ scene, index }) => item(book.id, scene, index, spoken))}</ul>
                </div>
              );
            }
            return (
              <div key={chapter.id} className="flex flex-col gap-2">
                {heading}
                {chapter.scenes.map((scene) => {
                  const title = scene.title || dict.structure.untitledScene;
                  return (
                    <div key={scene.id} className="flex flex-col">
                      <h5 className="flex flex-wrap items-baseline justify-between gap-x-2 px-2 text-sm font-medium">
                        <span className="break-words">{title}</span>
                        <span className="font-normal text-text-muted">{matches(scene.matchCount)}</span>
                      </h5>
                      <ul>{Array.from({ length: Math.max(1, scene.fragments.length) }, (_, i) => item(book.id, scene, i, title))}</ul>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
