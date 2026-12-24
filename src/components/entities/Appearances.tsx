"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { foundByLabel } from "@/i18n/found-by";
import { entityEditApi, type Appearances as Data } from "@/lib/entities/client";
import { Button } from "../Button";
import { GuardedLink } from "../leave-guard";
import { Skeleton } from "../Skeleton";

export type AppearancesState =
  | { phase: "loading" }
  | { phase: "ready"; books: Data["books"] }
  | { phase: "error"; error: ApiError };

/** Se piden aparte de la ficha: si fallan (comparten límite con la búsqueda), la ficha se edita igual. */
export function useAppearances(entityId: string) {
  const [state, setState] = useState<AppearancesState>({ phase: "loading" });
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let late = false;
    void entityEditApi.appearances(entityId).then((result) => {
      if (late) return;
      setState(result.ok ? { phase: "ready", books: result.data.books } : { phase: "error", error: result.error });
    });
    return () => {
      late = true;
    };
  }, [entityId, again]);
  const retry = () => {
    setState({ phase: "loading" });
    setAgain((n) => n + 1);
  };
  return { state, retry };
}

export const sceneCount = (books: Data["books"]) => books.reduce((n, book) => n + book.scenes.length, 0);

type ListProps = {
  state: AppearancesState;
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
              {book.scenes.map((scene) => (
                <li key={scene.id}>
                  {link(
                    book.id,
                    scene.id,
                    "flex min-h-9 flex-wrap items-center gap-x-2 rounded-control px-2 hover:bg-sheet active:bg-divider",
                    <>
                      <span className="break-words underline underline-offset-4">{scene.title || structure.untitledScene}</span>
                      <span className="text-sm break-words text-text-muted">{scene.chapter.title || structure.untitledChapter}</span>
                      <span className="text-sm text-text-muted">{foundByLabel(scene.foundBy, dict)}</span>
                    </>,
                  )}
                </li>
              ))}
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
          <GuardedLink href={`/${lang}/projects/${bookId}?scene=${sceneId}`} leave={leave} className={className}>
            {children}
          </GuardedLink>
        )}
      />
    </section>
  );
}
