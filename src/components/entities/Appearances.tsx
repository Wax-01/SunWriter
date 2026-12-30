"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { chapterLabel, chapterWords, spokenNumbering } from "@/lib/editor/chapter-label";
import { ChapterName } from "../ChapterName";
import { foundByLabel } from "@/i18n/found-by";
import { createAppearances, placesOf, type AppearancesResult, type AppearancesStore } from "@/lib/entities/appearances";
import { entityEditApi } from "@/lib/entities/client";
import { Button } from "../Button";
import { GuardedLink } from "../leave-guard";
import { Skeleton } from "../Skeleton";
import { outsideSceneHref } from "@/lib/editor/panel-view";

/** El estado de unas apariciones: cerradas o abiertas, y lo que se ha pedido. */
export function useAppearancesStore(entityId: string): AppearancesStore {
  const [store] = useState(() => createAppearances(entityEditApi, entityId));
  return store;
}

export function useAppearancesView(store: AppearancesStore) {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** En la pantalla de la ficha se piden al mostrarla. Aparte de la ficha: si fallan, la ficha se edita igual. */
export function useAppearances(entityId: string) {
  const store = useAppearancesStore(entityId);
  const { result } = useAppearancesView(store);
  useEffect(() => void store.load(), [store]);
  const state: AppearancesResult = result.phase === "idle" ? { phase: "loading" } : result;
  return { state, retry: () => void store.retry() };
}

type ListProps = {
  state: AppearancesResult;
  onRetry: () => void;
  dict: Dictionary["entities"];
  errors: Dictionary["errors"];
  structure: Dictionary["editor"]["structure"];
  /** El enlace a una escena: en la pantalla de la ficha y en el editor se abre de forma distinta. */
  link: (bookId: string, sceneId: string, className: string, children: ReactNode) => ReactNode;
};

/** La carga, el error y las escenas. La usan la pantalla de la ficha y el panel del editor. */
export function AppearanceList({ state, onRetry, dict, errors, structure, link }: ListProps) {
  return (
    <>
      {state.phase === "loading" && (
        <div role="status" aria-busy="true">
          <span className="sr-only">{dict.appearancesLoading}</span>
          <Skeleton className="h-5 w-3/5" />
        </div>
      )}
      {state.phase === "error" && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert">{translateEntityError(errors, state.error)}</p>
          <Button variant="secondary" onClick={onRetry}>
            {dict.retry}
          </Button>
        </div>
      )}
      {state.phase === "ready" && state.books.length === 0 && <p className="text-text-muted">{dict.appearancesEmpty}</p>}
      {state.phase === "ready" &&
        state.books.map((book) => (
          <div key={book.id} className="flex flex-col gap-1">
            <h3 className="text-base font-semibold break-words">{book.title}</h3>
            <ul className="flex flex-col">
              {placesOf(book).map((scene) => {
                const words = chapterWords(structure);
                const chapter = (
                  <ChapterName
                    shown={chapterLabel(scene.chapter, scene.chapter.numbering, words)}
                    spoken={chapterLabel(scene.chapter, spokenNumbering(scene.chapter.numbering), words)}
                  />
                );
                return (
                  <li key={scene.id}>
                    {link(
                      book.id,
                      scene.id,
                      "flex min-h-9 flex-wrap items-center gap-x-2 rounded-control px-2 hover:bg-sheet active:bg-divider",
                      <>
                        {/* Sin escenas se nombra el capítulo (ADR 0023). */}
                        <span className="break-words underline underline-offset-4">
                          {book.withoutScenes ? chapter : scene.title || structure.untitledScene}
                        </span>
                        {!book.withoutScenes && <span className="text-sm break-words text-text-muted">{chapter}</span>}
                        <span className="text-sm text-text-muted">{foundByLabel(scene.foundBy, dict)}</span>
                      </>,
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
    </>
  );
}

type Props = Omit<ListProps, "link"> & { lang: Locale; leave: Dictionary["leave"] };

export function Appearances({ lang, leave, ...list }: Props) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{list.dict.appearancesTitle}</h2>
      <AppearanceList
        {...list}
        link={(bookId, sceneId, className, children) => (
          <GuardedLink href={outsideSceneHref(lang, bookId, sceneId)} leave={leave} className={className}>
            {children}
          </GuardedLink>
        )}
      />
    </section>
  );
}
