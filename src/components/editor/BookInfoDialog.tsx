"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { X } from "@phosphor-icons/react/ssr";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill, formatNumber } from "@/i18n/format";
import type { Entity, Group } from "@/lib/entities/client";
import { ChapterName } from "../ChapterName";
import { chapterLabels, chapterWords, spokenNumbering, type ChapterNumbering } from "@/lib/editor/chapter-label";
import { bookStats, countCharacters, latestDocs } from "@/lib/editor/book-stats";
import type { MentionState } from "@/lib/editor/mention-store";
import type { LiveCounts } from "@/lib/editor/pages";
import { characterNames, repeatedWords } from "@/lib/editor/repeated-words";
import { manuscriptApi, type OutlineChapter, type Scene } from "@/lib/manuscript/client";
import { docToText, mentionNames } from "@/server/manuscript/content";
import { Button } from "../Button";
import { Skeleton } from "../Skeleton";
import { currentRegistry } from "./session";

type Texts = { status: "loading" } | { status: "error"; error: ApiError } | { status: "ready"; scenes: readonly Scene[] };

type BookInfoDialogProps = {
  projectId: string;
  lang: Locale;
  dict: Dictionary["editor"];
  /** La estructura a la vista: de ella salen las mismas cifras que las del contador. */
  chapters: readonly OutlineChapter[];
  numbering: ChapterNumbering | null;
  /** Sin la fila «Escenas». */
  withoutScenes: boolean;
  createdAt: string;
  live: LiveCounts;
  currentChapterId: string | null;
  /** El «Cargando las fichas…» que ya usa el buscador de `@`. */
  loadingCards: string;
  /** Las fichas del libro y de su saga. */
  entities: readonly Entity[];
  /** Sus grupos: dicen qué nombres se cuentan. */
  groups: readonly Group[];
  entitiesStatus: MentionState["status"];
  /** Vuelve a pedir las fichas; se resuelve al llegar la respuesta, haya ido bien o no. */
  onReloadEntities: () => Promise<unknown>;
  explain: (error: ApiError) => string;
  onClose: () => void;
};

/**
 * El fondo oscurecido es parte del `<dialog>`: se distingue por la posición. Su relleno y su barra de desplazamiento
 * quedan dentro de la caja, y la lista del selector, aunque sobresalga, no tiene al diálogo como destino.
 */
function onBackdrop({ target, currentTarget, clientX, clientY }: MouseEvent) {
  if (target !== currentTarget) return false;
  const box = currentTarget.getBoundingClientRect();
  return clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom;
}

// Diálogo nativo modal, como el de exportar: atrapa el foco y se cierra con Escape; además, al pulsar fuera. Se monta
// al abrirlo.
export function BookInfoDialog({ projectId, lang, dict, chapters, numbering, withoutScenes, createdAt, live, currentChapterId, loadingCards, entities, groups, entitiesStatus, onReloadEntities, explain, onClose }: BookInfoDialogProps) {
  const t = dict.bookInfo;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const repeatedId = useId();
  const chapterSelectId = useId();
  const [texts, setTexts] = useState<Texts>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [chosen, setChosen] = useState(currentChapterId);
  const [reloadingEntities, setReloadingEntities] = useState(false);
  // Cada «Reintentar» desaparece al pulsarlo: antes, el foco pasa a algo que sigue en la ventana.
  const title = useRef<HTMLHeadingElement>(null);
  const chapterSelect = useRef<HTMLSelectElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  /** Se empezó a pulsar en el fondo: seleccionar texto dentro y soltar fuera no cierra. */
  const pressedOutside = useRef(false);

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      // El título admite el foco por programa y el diálogo se lo daría a él, por ir primero.
      closeButton.current?.focus();
    }
    return () => dialog?.close();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void manuscriptApi.getManuscript(projectId).then((result) => {
      if (cancelled) return;
      if (!result.ok) return setTexts({ status: "error", error: result.error });
      setTexts({ status: "ready", scenes: result.data.chapters.flatMap((c) => c.scenes) });
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, attempt]);

  // El texto plano de cada escena, con el nombre actual de cada ficha mencionada.
  const plain = useMemo(() => {
    if (texts.status !== "ready") return null;
    const resolve = mentionNames(new Map(entities.map((e) => [e.id.toLowerCase(), e.name])));
    const sceneIds = chapters.flatMap((c) => c.scenes.map((s) => s.id));
    const docs = latestDocs(sceneIds, texts.scenes, (id, version) => currentRegistry()?.newerThan(id, version) ?? null);
    return new Map([...docs].map(([id, doc]) => [id, docToText(doc, resolve)]));
  }, [texts, entities, chapters]);
  const textsOf = (scenes: readonly { id: string }[]) => (plain ? scenes.map((scene) => plain.get(scene.id) ?? "") : []);

  const stats = bookStats(chapters, live);
  const characters = plain ? countCharacters(textsOf(chapters.flatMap((c) => c.scenes))) : null;
  const chapter = chapters.find((c) => c.id === chosen) ?? chapters[0];
  const repeated = chapter && plain && entitiesStatus === "ready" ? repeatedWords(textsOf(chapter.scenes), characterNames(entities, groups)) : null;

  const number = (value: number) => formatNumber(value, lang);
  const wordsText = (words: number) => (words === 1 ? dict.wordsOne : fill(dict.wordsOther, { n: number(words) }));
  const labels = chapterLabels(chapters, numbering, chapterWords(dict.structure));
  const spoken = chapterLabels(chapters, spokenNumbering(numbering), chapterWords(dict.structure));
  /** Con título propio se antepone el lugar en el libro, para distinguir los capítulos sin título. */
  const chapterName = (index: number, names: ReadonlyMap<string, string>) => {
    const { id, title } = chapters[index - 1];
    return numbering === "none" ? `${index}. ${title || dict.structure.untitledChapter}` : names.get(id)!;
  };
  /** Una cifra que depende de los textos. */
  const fromTexts = (value: number | undefined): ReactNode =>
    value !== undefined ? number(value)
    : texts.status === "error" ? t.unavailable
    : <Skeleton className="h-5 w-16" />;

  const figures: [label: string, value: ReactNode][] = [
    [t.pages, number(stats.pages)],
    [t.chapters, number(stats.chapters)],
    ...(withoutScenes ? [] : [[t.scenes, number(stats.scenes)] as [string, ReactNode]]),
    [t.words, number(stats.words)],
    [t.charactersWithSpaces, fromTexts(characters?.withSpaces)],
    [t.charactersWithoutSpaces, fromTexts(characters?.withoutSpaces)],
    [t.average, number(stats.average)],
    ...(stats.longest
      ? [[
          t.longest,
          <>
            <ChapterName shown={chapterName(stats.longest.number, labels)} spoken={chapterName(stats.longest.number, spoken)} />
            {` · ${wordsText(stats.longest.words)}`}
          </>,
        ] as [string, ReactNode]]
      : []),
    [t.created, new Intl.DateTimeFormat(lang, { dateStyle: "long" }).format(new Date(createdAt))],
  ];

  const loading = (
    <div className="flex flex-col gap-2">
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-4/5" />
    </div>
  );

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onPointerDown={(event) => {
        pressedOutside.current = onBackdrop(event);
      }}
      onClick={(event) => {
        if (pressedOutside.current && onBackdrop(event)) onClose();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Chrome puede cerrarlo sin preguntar (Escape dos veces): el estado lo sigue. El aviso llega tarde: si el
      // diálogo ya se volvió a abrir (el efecto se repite en desarrollo), no cuenta.
      onClose={() => !ref.current?.open && onClose()}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-sheet border border-border bg-sheet p-4 text-text backdrop:bg-black/50 sm:p-6"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <h2 ref={title} id={titleId} tabIndex={-1} className="text-lg font-semibold">
            {t.title}
          </h2>
          <button ref={closeButton} type="button" onClick={onClose} aria-label={t.close} className="inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-surface">
            <X aria-hidden="true" size={18} />
          </button>
        </div>

        {/* Siempre presente, para que se anuncie la carga. */}
        <p role="status" className="sr-only">
          {texts.status === "loading" ? t.loading : ""}
        </p>

        {/* Cada par en su línea: un valor largo baja a la siguiente en vez de estrechar las etiquetas. */}
        <dl className="flex flex-col gap-2 text-base">
          {figures.map(([label, value]) => (
            <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4">
              <dt className="text-text-muted">{label}</dt>
              <dd className="ml-auto max-w-full text-right font-medium break-words">{value}</dd>
            </div>
          ))}
        </dl>

        {texts.status === "error" && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-control border border-error bg-error-surface p-3 text-base">
            <p>
              {t.loadError} {explain(texts.error)}
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                title.current?.focus();
                setTexts({ status: "loading" });
                setAttempt((n) => n + 1);
              }}
            >
              {dict.retry}
            </Button>
          </div>
        )}

        <section aria-labelledby={repeatedId} className="flex flex-col gap-3 border-t border-divider pt-4">
          <h3 id={repeatedId} className="text-base font-semibold">
            {t.repeated}
          </h3>
          {!chapter ? (
            <p className="text-base text-text-muted">{t.noChapters}</p>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <label htmlFor={chapterSelectId} className="text-sm font-medium">
                  {t.chapterLabel}
                </label>
                <select
                  ref={chapterSelect}
                  id={chapterSelectId}
                  value={chapter.id}
                  onChange={(event) => setChosen(event.target.value)}
                  className="min-h-10 max-w-full rounded-control border border-border bg-sheet px-2 text-base"
                >
                  {chapters.map((c, index) => (
                    <option key={c.id} value={c.id}>
                      {chapterName(index + 1, spoken)}
                    </option>
                  ))}
                </select>
              </div>
              <div aria-live="polite">
                {reloadingEntities ? (
                  <div className="flex flex-col gap-2">
                    <p className="text-base text-text-muted">{loadingCards}</p>
                    {loading}
                  </div>
                ) : entitiesStatus === "error" ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-base">{t.entitiesError}</p>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        chapterSelect.current?.focus();
                        setReloadingEntities(true);
                        void onReloadEntities().finally(() => setReloadingEntities(false));
                      }}
                    >
                      {dict.retry}
                    </Button>
                  </div>
                ) : texts.status === "error" ? (
                  <p className="text-base">{t.unavailable}</p>
                ) : !repeated ? (
                  loading
                ) : repeated.top.length === 0 ? (
                  <p className="text-base text-text-muted">{repeated.words ? t.onlyExcluded : t.emptyChapter}</p>
                ) : (
                  <ol className="flex list-inside list-decimal flex-col gap-1 text-base">
                    {repeated.top.map(({ word, count }) => (
                      <li key={word}>
                        <span className="font-medium break-all">{word}</span>
                        <span className="text-text-muted"> · {number(count)}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </dialog>
  );
}
