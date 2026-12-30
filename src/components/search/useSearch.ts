"use client";

// El estado de la búsqueda. Vive en el editor y no en el panel: al cerrarlo se conservan el texto y los resultados
// mientras no se salga del libro.
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { ApiError } from "@/i18n/auth-errors";
import { TIMED_OUT, within } from "@/lib/editor/drafts";
import { searchText, type SearchBook, type SearchResult } from "@/lib/search/client";
import { readQuery } from "@/lib/search/query";
import { mergePages, sceneIds } from "@/lib/search/results";

const DEBOUNCE = 400;
/** Lo que se espera al guardado de la escena abierta antes de buscar. */
const SAVE_WAIT = 1000;

export type Scope = "book" | "series";

export type SearchState =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "error"; error: ApiError }
  | {
      phase: "ready";
      /** Lo buscado, que puede no ser ya lo escrito. */
      query: string;
      scope: Scope;
      books: SearchBook[];
      /** En qué se cuenta `total`. */
      unit: SearchResult["unit"];
      total: number;
      nextCursor: string | null;
      more: "idle" | "loading" | ApiError;
      /** Tras «Cargar más», la primera escena nueva. Un objeto distinto en cada carga. */
      added: { sceneId: string | undefined } | null;
    };

type Options = {
  projectId: string;
  seriesId: string | null;
  /** Guarda la escena abierta si tiene cambios. */
  savePending: () => Promise<unknown>;
};

export function useSearch({ projectId, seriesId, savePending }: Options) {
  const [input, setInput] = useState("");
  const [scope, setScope] = useState<Scope>("book");
  const [state, setState] = useState<SearchState>({ phase: "idle" });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  /** La petición en curso: la siguiente la cancela, y una respuesta tardía no se aplica. */
  const request = useRef<AbortController | null>(null);
  /** Lo que se está buscando o ya se ve, para no pedirlo dos veces. */
  const asked = useRef<string | null>(null);
  /** Hasta cuándo no se busca solo, tras un `rate_limited`. */
  const blockedUntil = useRef(0);

  const stop = useCallback(() => {
    clearTimeout(timer.current);
    request.current?.abort();
    request.current = null;
  }, []);

  const where = useCallback(
    (scope: Scope) => (scope === "series" && seriesId ? { seriesId } : { projectId }),
    [projectId, seriesId],
  );

  const failed = (error: ApiError) => {
    if (error.code === "rate_limited") blockedUntil.current = Date.now() + (error.retryAfterSeconds ?? 60) * 1000;
  };

  async function run(query: string, scope: Scope) {
    stop();
    const controller = (request.current = new AbortController());
    asked.current = `${scope} ${query}`;
    setState({ phase: "loading" });
    // Un fallo o una demora al guardar no impiden buscar.
    await within(savePending(), SAVE_WAIT).catch(() => TIMED_OUT);
    if (controller.signal.aborted) return;
    const result = await searchText(where(scope), query, null, controller.signal);
    if (controller.signal.aborted) return;
    if (!result.ok) {
      asked.current = null;
      failed(result.error);
      return setState({ phase: "error", error: result.error });
    }
    const { books, nextCursor, unit, totalScenes, totalChapters } = result.data;
    const total = (unit === "chapters" ? totalChapters : totalScenes) ?? 0;
    setState({ phase: "ready", query, scope, books, unit, total, nextCursor, more: "idle", added: null });
  }

  /** Lo escrito o el alcance cambiaron. `now`: con Enter o el selector, sin esperar. */
  function change(nextInput: string, nextScope: Scope, now = false) {
    setInput(nextInput);
    setScope(nextScope);
    clearTimeout(timer.current);
    const { text, problem } = readQuery(nextInput);
    if (problem) {
      stop();
      asked.current = null;
      return setState({ phase: "idle" });
    }
    const key = `${nextScope} ${text}`;
    if (now) {
      // Enter repite una búsqueda ya respondida (el texto pudo cambiar), no una que sigue en camino.
      if (asked.current !== key || state.phase !== "loading") void run(text, nextScope);
    } else if (asked.current !== key && Date.now() >= blockedUntil.current) {
      timer.current = setTimeout(() => {
        // Pudo llegar un `rate_limited` durante la espera.
        if (Date.now() >= blockedUntil.current) void run(text, nextScope);
      }, DEBOUNCE);
    }
  }

  async function loadMore() {
    if (state.phase !== "ready" || !state.nextCursor || state.more === "loading") return;
    const { query, scope: searched, nextCursor } = state;
    const controller = (request.current = new AbortController());
    setState({ ...state, more: "loading" });
    const result = await searchText(where(searched), query, nextCursor, controller.signal);
    if (controller.signal.aborted) return;
    if (!result.ok) failed(result.error);
    setState((now) => {
      if (now.phase !== "ready") return now;
      if (!result.ok) return { ...now, more: result.error };
      const known = new Set(sceneIds(now.books));
      const added = { sceneId: sceneIds(result.data.books).find((id) => !known.has(id)) };
      return { ...now, books: mergePages(now.books, result.data.books), nextCursor: result.data.nextCursor, more: "idle", added };
    });
  }

  // Al salir del libro (Next conserva la pantalla oculta) se empieza de cero.
  useLayoutEffect(
    () => () => {
      stop();
      asked.current = null;
      setInput("");
      setScope("book");
      setState({ phase: "idle" });
    },
    [stop],
  );

  return {
    input,
    scope,
    state,
    hasSeries: seriesId !== null,
    type: (value: string) => change(value, scope),
    submit: () => change(input, scope, true),
    changeScope: (value: Scope) => change(input, value, true),
    loadMore,
    /** El libro cambió de modo: lo que se ve está agrupado y contado como antes, así que se pide de nuevo. */
    refresh: () => {
      if (state.phase === "ready") void run(state.query, state.scope);
    },
  };
}

export type Search = ReturnType<typeof useSearch>;
