"use client";

import { useEffect, useId, useRef, type Ref } from "react";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { translateSearchError } from "@/i18n/search-errors";
import { readQuery } from "@/lib/search/query";
import { loadedCount } from "@/lib/search/results";
import { Button } from "../Button";
import { Skeleton } from "../Skeleton";
import { firstResultSelector, SearchResults, type OpenResult } from "./SearchResults";
import type { Scope, Search } from "./useSearch";

type Props = {
  search: Search;
  dict: Dictionary["editor"];
  errors: Dictionary["errors"];
  inputRef: Ref<HTMLInputElement>;
  onBack: () => void;
  onOpen: OpenResult;
};

export function SearchPanel({ search, dict, errors, inputRef, onBack, onOpen }: Props) {
  const t = dict.search;
  const { input, scope, state } = search;
  const id = useId();
  const root = useRef<HTMLElement>(null);
  const { problem } = readQuery(input);
  const hint = problem === "too_long" ? t.tooLong : problem === "too_short" ? t.tooShort : null;

  // Tras «Cargar más» el foco va a lo nuevo, salvo que la persona ya esté en otra cosa.
  const added = state.phase === "ready" ? state.added : null;
  const handled = useRef(added);
  useEffect(() => {
    if (handled.current === added) return;
    handled.current = added;
    const focused = document.activeElement;
    // Al quitarse el botón (última página) el foco queda en `body`.
    if (!added?.sceneId || (focused !== document.body && !focused?.matches("[data-load-more]"))) return;
    root.current?.querySelector<HTMLElement>(`[data-scene="${CSS.escape(added.sceneId)}"]`)?.focus();
  }, [added]);

  const chapters = state.phase === "ready" && state.unit === "chapters";
  const count =
    state.phase !== "ready" ? null
    : state.total === 0 ? fill(chapters ? t.noneChapters : t.none, { q: state.query })
    : state.total === 1 ? fill(chapters ? t.foundOneChapter : t.foundOne, { q: state.query })
    : fill(chapters ? t.foundOtherChapters : t.foundOther, { n: state.total, q: state.query });

  return (
    <section ref={root} aria-label={t.title} className="flex flex-col gap-3 p-3">
      <button type="button" onClick={onBack} className="flex min-h-9 items-center gap-1.5 self-start rounded-control px-2 text-sm hover:bg-sheet">
        <ArrowLeft aria-hidden="true" size={16} />
        {t.back}
      </button>
      <h2 className="text-lg font-semibold">{t.title}</h2>
      <form
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          search.submit();
        }}
        className="flex flex-col gap-2"
      >
        <label htmlFor={id} className="text-sm font-medium">
          {t.label}
        </label>
        <input
          ref={inputRef}
          id={id}
          type="search"
          value={input}
          autoComplete="off"
          enterKeyHint="search"
          aria-invalid={problem === "too_long" || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          onChange={(event) => search.type(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "ArrowDown") return;
            const first = root.current?.querySelector<HTMLElement>(firstResultSelector);
            if (!first) return;
            event.preventDefault();
            first.focus();
          }}
          className="min-h-10 w-full rounded-control border border-border bg-sheet px-3 text-base"
        />
        {hint && (
          <p id={`${id}-hint`} className={`text-sm ${problem === "too_long" ? "text-error" : "text-text-muted"}`}>
            {hint}
          </p>
        )}
        {search.hasSeries && (
          <fieldset className="flex flex-wrap gap-x-4">
            <legend className="text-sm font-medium">{t.scope}</legend>
            {(["book", "series"] as const satisfies readonly Scope[]).map((value) => (
              <label key={value} className="flex min-h-9 items-center gap-2 text-sm">
                <input type="radio" name={`${id}-scope`} checked={scope === value} onChange={() => search.changeScope(value)} />
                {value === "book" ? t.thisBook : t.wholeSeries}
              </label>
            ))}
          </fieldset>
        )}
      </form>

      {/* Siempre presente: así se anuncia cada cambio. */}
      <div role="status" className="text-sm">
        {state.phase === "loading" && <span className="sr-only">{t.loading}</span>}
        {count && <p className={state.phase === "ready" && state.total === 0 ? "text-text-muted" : "font-medium"}>{count}</p>}
        {state.phase === "error" && (
          <p className="rounded-control border border-error bg-error-surface p-2">{translateSearchError(errors, state.error)}</p>
        )}
        {state.phase === "ready" && state.added && (
          <p className="sr-only">{fill(chapters ? t.showingChapters : t.showing, { n: loadedCount(state.books, state.unit), total: state.total })}</p>
        )}
        {state.phase === "ready" && typeof state.more === "object" && (
          <p className="mt-2 rounded-control border border-error bg-error-surface p-2">{translateSearchError(errors, state.more)}</p>
        )}
      </div>

      {state.phase === "loading" && (
        <div aria-hidden="true" className="flex flex-col gap-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
      {state.phase === "error" && !problem && (
        <Button variant="secondary" onClick={search.submit}>
          {t.retry}
        </Button>
      )}
      {state.phase === "ready" && (
        <SearchResults
          // Otra búsqueda empieza de nuevo por el primero.
          key={`${state.scope} ${state.query}`}
          books={state.books}
          showBooks={state.scope === "series"}
          dict={dict}
          onOpen={onOpen}
          onLeaveTop={() => document.getElementById(id)?.focus()}
        />
      )}
      {state.phase === "ready" && state.nextCursor && (
        // Sin `disabled` mientras carga: un botón deshabilitado pierde el foco.
        <Button
          variant="secondary"
          data-load-more
          onClick={() => void search.loadMore()}
          aria-disabled={state.more === "loading" || undefined}
          aria-busy={state.more === "loading" || undefined}
          className="aria-disabled:cursor-not-allowed aria-disabled:bg-disabled-surface aria-disabled:text-disabled-text"
        >
          {state.more === "loading" ? t.loadingMore : t.loadMore}
        </Button>
      )}
    </section>
  );
}
