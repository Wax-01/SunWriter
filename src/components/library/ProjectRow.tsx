"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowSquareOut, CaretDown, CaretRight, ListChecks } from "@phosphor-icons/react/ssr";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import { translateManuscriptError } from "@/i18n/manuscript-errors";
import { chapterLabels, spokenNumbering, type ChapterNumbering, type ChapterWords } from "@/lib/editor/chapter-label";
import { requestSheetFocus } from "@/lib/editor/sheet-focus";
import { ChapterName } from "../ChapterName";
import { entitiesApi, type Entity, type Group } from "@/lib/entities/client";
import { groupName, typeOf } from "@/lib/entities/groups";
import { entitySections } from "@/lib/editor/entity-sections";
import { createChapterWithScene, createFirstScene, type ChapterSetup, type NewChapterResult } from "@/lib/library/new-chapter";
import { manuscriptApi, type Outline, type Preferences } from "@/lib/manuscript/client";
import { Button, buttonClasses } from "../Button";
import { ChapterSetupDialog } from "../editor/ChapterSetupDialog";
import { keepFocus } from "../keep-focus";
import { Skeleton } from "../Skeleton";
import { LocalDate } from "./LocalDate";
import { outsideSceneHref } from "@/lib/editor/panel-view";

export type LibraryDict = {
  library: Dictionary["library"];
  /** Los de `library` que cambian en un libro que se escribe sin escenas. */
  withoutScenes: Dictionary["withoutScenes"]["library"];
  withoutScenesErrors: Dictionary["withoutScenes"]["errors"]["manuscript"];
  /** De aquí salen los nombres de los grupos por defecto. */
  entities: Dictionary["entities"];
  updated: string;
  words: ChapterWords;
  chapterDialogs: Dictionary["chapterDialogs"];
  errors: Dictionary["errors"];
};

export type LibraryProject = { id: string; title: string; updatedAt: string };

type Props = { lang: Locale; view: Preferences["projectsView"]; project: LibraryProject; dict: LibraryDict };

/** Un libro de la biblioteca: el enlace que lo abre y, aparte, el botón que despliega sus capítulos y fichas. */
export function ProjectRow({ lang, view, project, dict }: Props) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const t = dict.library;
  const Caret = open ? CaretDown : CaretRight;
  const cards = view === "cards";
  // Cambiar de vista cambia solo las clases: lo desplegado sigue abierto. El recuadro abierto ocupa todo el ancho.
  const box = cards ? `flex min-w-0 flex-col rounded-sheet border border-divider bg-sheet ${open ? "col-span-full" : ""}` : "";
  const start = cards ? (open ? "rounded-tl-sheet" : "rounded-l-sheet") : "";
  const end = cards ? (open ? "rounded-tr-sheet" : "rounded-r-sheet") : "";
  return (
    <li className={box}>
      <div className={`flex items-stretch ${cards && !open ? "flex-1" : ""}`}>
        <button
          type="button"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label={fill(open ? t.collapse : t.expand, { title: project.title })}
          className={`inline-flex min-w-11 shrink-0 items-center justify-center hover:bg-surface active:bg-divider ${start}`}
        >
          <Caret aria-hidden="true" size={18} />
        </button>
        <Link
          href={`/${lang}/projects/${project.id}`}
          className={`flex min-h-14 min-w-0 flex-1 flex-col justify-center gap-0.5 px-3 py-2 hover:bg-surface active:bg-divider ${end}`}
        >
          <span className="text-base font-medium break-words">{project.title}</span>
          <span className="text-sm text-text-muted">
            <LocalDate date={project.updatedAt} lang={lang} template={dict.updated} />
          </span>
        </Link>
      </div>
      <div id={panelId} hidden={!open}>
        {open && (
          <div className="grid gap-6 border-t border-divider px-4 py-4 md:grid-cols-2">
            <Chapters lang={lang} projectId={project.id} dict={dict} />
            <Cards lang={lang} projectId={project.id} dict={dict} />
            <Link
              href={`/${lang}/projects/${project.id}/outline`}
              className={`${buttonClasses("secondary")} gap-2 justify-self-start md:col-span-2`}
            >
              <ListChecks aria-hidden="true" size={18} />
              {t.outline}
            </Link>
          </div>
        )}
      </div>
    </li>
  );
}

type ColumnProps = { lang: Locale; projectId: string; dict: LibraryDict };
type Load<T> = { phase: "loading" } | { phase: "ready"; data: T } | { phase: "error"; error: ApiError };

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-6 w-4/5" />
      <Skeleton className="h-6 w-3/5" />
    </div>
  );
}

function Failed({ message, retry, onRetry }: { message: string; retry: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="alert">{message}</p>
      <Button variant="secondary" onClick={onRetry}>
        {retry}
      </Button>
    </div>
  );
}

// Se monta al desplegar, así que cada vez se vuelven a pedir los datos.
function Chapters({ lang, projectId, dict }: ColumnProps) {
  const router = useRouter();
  const [state, setState] = useState<Load<Outline>>({ phase: "loading" });
  const withoutScenes = state.phase === "ready" && state.data.project.without_scenes;
  const t = withoutScenes ? { ...dict.library, ...dict.withoutScenes } : dict.library;
  const errors = withoutScenes ? { ...dict.errors, manuscript: { ...dict.errors.manuscript, ...dict.withoutScenesErrors } } : dict.errors;
  const [setup, setSetup] = useState<{ askNumbering: boolean; askDescription: boolean } | null>(null);
  /** Los capítulos con la descripción desplegada. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const descriptionId = useId();
  const [notice, setNotice] = useState<string | null>(null);
  /** El capítulo cuya escena se crea, "new" para un capítulo nuevo, o null. */
  const [busy, setBusy] = useState<string | null>(null);
  const running = useRef(false);
  /** Algo pudo crearse y la lista no se ha podido volver a leer: antes de repetir hay que verla. */
  const stale = useRef(false);

  const apply = useCallback((result: Awaited<ReturnType<typeof manuscriptApi.getOutline>>) => {
    if (result.ok) {
      stale.current = false;
      setState({ phase: "ready", data: result.data });
    } else {
      // Lo que ya se veía se conserva.
      setState((s) => (s.phase === "ready" ? s : { phase: "error", error: result.error }));
    }
    return result.ok;
  }, []);
  const reload = useCallback(async () => apply(await manuscriptApi.getOutline(projectId)), [apply, projectId]);

  useEffect(() => {
    void manuscriptApi.getOutline(projectId).then(apply);
  }, [apply, projectId]);

  useLayoutEffect(
    () => () => {
      setNotice(null);
      setSetup(null);
    },
    [],
  );

  async function create(id: string, run: () => Promise<NewChapterResult>) {
    if (running.current) return;
    running.current = true;
    const restoreFocus = keepFocus();
    setBusy(id);
    setNotice(null);
    if (stale.current) {
      setNotice((await reload()) ? t.checkFirst : t.reloadFirst);
    } else {
      const result = await run();
      if (result.kind === "ready") {
        requestSheetFocus(result.sceneId);
        router.push(outsideSceneHref(lang, projectId, result.sceneId));
      } else if (result.kind === "not_created") {
        setNotice(translateManuscriptError(errors, result.error));
        if (result.bookSaved) {
          // Sin verlo, el siguiente intento volvería a preguntar y podría pisar lo elegido.
          stale.current = true;
          await reload();
        }
      } else if (result.kind === "missing_scene") {
        setNotice(fill(t.sceneFailed, { message: translateManuscriptError(errors, result.error) }));
        // El capítulo ya existe: hasta verlo en la lista no se puede pedir otro.
        stale.current = true;
        await reload();
      } else {
        stale.current = true;
        setNotice((await reload()) ? t.checkFirst : t.reloadFirst);
      }
    }
    running.current = false;
    setBusy(null);
    restoreFocus();
  }

  const createChapter = (chosen?: ChapterSetup) => void create("new", () => createChapterWithScene(manuscriptApi, projectId, chosen));

  /** Como en el editor: primero se pregunta lo que toque. */
  function requestChapter({ project, chapters }: Outline) {
    const askNumbering = project.chapter_numbering === null && chapters.length === 0;
    const askDescription = project.ask_chapter_description;
    if (askNumbering || askDescription) return setSetup({ askNumbering, askDescription });
    createChapter();
  }

  const toggle = (id: string) =>
    setExpanded((all) => {
      const next = new Set(all);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const named = (numbering: ChapterNumbering | null) =>
    state.phase === "ready" ? chapterLabels(state.data.chapters, numbering, dict.words) : new Map<string, string>();
  const names = named(state.phase === "ready" ? state.data.project.chapter_numbering : null);
  /** Para los nombres accesibles: con «Capítulo» aunque a la vista solo vaya el número. */
  const spoken = named(state.phase === "ready" ? spokenNumbering(state.data.project.chapter_numbering) : null);

  return (
    <section className="flex min-w-0 flex-col items-start gap-3">
      <h2 className="text-base font-semibold">{t.chapters}</h2>
      {state.phase === "loading" && (
        <div className="w-full">
          <Loading label={t.loadingChapters} />
        </div>
      )}
      {state.phase === "error" && (
        <Failed
          message={translateManuscriptError(errors, state.error)}
          retry={t.retry}
          onRetry={() => {
            setState({ phase: "loading" });
            void reload();
          }}
        />
      )}
      {state.phase === "ready" && (
        <>
          {state.data.chapters.length === 0 ? (
            <p className="text-text-muted">{t.noChapters}</p>
          ) : (
            <ol className="flex w-full flex-col">
              {state.data.chapters.map((chapter) => {
                const title = spoken.get(chapter.id)!;
                const panel = `${descriptionId}-${chapter.id}`;
                const shown = expanded.has(chapter.id);
                const Arrow = shown ? CaretDown : CaretRight;
                const first = chapter.scenes[0];
                return (
                  <li key={chapter.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-expanded={shown}
                        aria-controls={panel}
                        onClick={() => toggle(chapter.id)}
                        className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-control px-2 text-left hover:bg-surface active:bg-divider"
                      >
                        <Arrow aria-hidden="true" size={14} className="shrink-0" />
                        <span className="min-w-0 break-words">
                          <ChapterName shown={names.get(chapter.id)!} spoken={title} />
                        </span>
                      </button>
                      {first ? (
                        <Link
                          href={outsideSceneHref(lang, projectId, first.id)}
                          aria-label={fill(t.openNamed, { title })}
                          className="inline-flex min-h-9 shrink-0 items-center rounded-control px-2 text-sm text-accent underline underline-offset-4 hover:bg-surface active:bg-divider"
                        >
                          {t.openInEditor}
                        </Link>
                      ) : (
                        <Button
                          variant="secondary"
                          aria-label={fill(t.createSceneFor, { title })}
                          loading={busy === chapter.id}
                          loadingLabel={t.creatingScene}
                          disabled={busy !== null}
                          onClick={() => void create(chapter.id, () => createFirstScene(manuscriptApi, chapter.id))}
                        >
                          {t.createScene}
                        </Button>
                      )}
                    </div>
                    <div id={panel} hidden={!shown}>
                      <p className={`px-2 py-1 pl-7 text-sm break-words whitespace-pre-line ${chapter.description ? "" : "text-text-muted"}`}>
                        {chapter.description || t.noDescription}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
          <Button
            loading={busy === "new"}
            loadingLabel={t.creatingChapter}
            disabled={busy !== null}
            onClick={() => requestChapter(state.data)}
          >
            {t.newChapter}
          </Button>
        </>
      )}
      {setup && (
        <ChapterSetupDialog
          askNumbering={setup.askNumbering}
          askDescription={setup.askDescription}
          dict={dict.chapterDialogs}
          onDone={(chosen) => {
            setSetup(null);
            createChapter(chosen);
          }}
        />
      )}
      <p role="status" className="text-base empty:hidden">
        {notice}
      </p>
    </section>
  );
}

// Los accesos a las fichas abren otra pestaña, y su nombre lo dice.
function Cards({ lang, projectId, dict }: ColumnProps) {
  const t = dict.library;
  const [state, setState] = useState<Load<{ entities: Entity[]; groups: Group[] }>>({ phase: "loading" });
  const [again, setAgain] = useState(0);
  const list = `/${lang}/projects/${projectId}/entities`;

  useEffect(() => {
    let late = false;
    void Promise.all([entitiesApi.list(projectId), entitiesApi.listGroups(projectId)]).then(([result, groups]) => {
      if (late) return;
      if (result.ok && groups.ok) {
        return setState({ phase: "ready", data: { entities: result.data.entities, groups: groups.data.groups } });
      }
      const error = !result.ok ? result.error : !groups.ok ? groups.error : null;
      // Si falla al volver a la pestaña, se conserva lo que ya se veía.
      if (error) setState((s) => (s.phase === "ready" ? s : { phase: "error", error }));
    });
    return () => {
      late = true;
    };
  }, [projectId, again]);

  // Al volver a la pestaña se piden otra vez: pudieron cambiar en otra.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setAgain((n) => n + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  const row = "flex min-h-9 items-center gap-2 rounded-control px-2 hover:bg-surface active:bg-divider";
  const newTab = (className: string, href: string, children: string, extra?: string) => (
    <a href={href} target="_blank" rel="noopener" className={className}>
      <span className={`min-w-0 break-words ${className === row ? "underline underline-offset-4" : ""}`}>{children}</span>
      {extra && <span className="shrink-0 text-sm text-text-muted">{extra}</span>}
      <ArrowSquareOut aria-hidden="true" size={16} className="shrink-0" />
      <span className="sr-only">{t.newTab}</span>
    </a>
  );
  // Solo los grupos que tienen fichas.
  const sections =
    state.phase === "ready"
      ? entitySections(state.data.entities, state.data.groups, lang).filter((s) => s.entities.length > 0)
      : [];

  return (
    <section className="flex min-w-0 flex-col gap-3">
      <h2 className="text-base font-semibold">{t.cards}</h2>
      {state.phase === "loading" && <Loading label={t.loadingCards} />}
      {state.phase === "error" && (
        <Failed
          message={translateEntityError(dict.errors, state.error)}
          retry={t.retry}
          onRetry={() => {
            setState({ phase: "loading" });
            setAgain((n) => n + 1);
          }}
        />
      )}
      {state.phase === "ready" &&
        (sections.length === 0 ? (
          <p className="text-text-muted">{t.noCards}</p>
        ) : (
          sections.map(({ group, entities }) => (
            <div key={group.id} className="flex flex-col gap-1">
              <h3 className="text-sm font-medium break-words text-text-muted">{groupName(group, dict.entities)}</h3>
              <ul className="flex flex-col">
                {entities.map((e) => (
                  <li key={e.id}>{newTab(row, `${list}/${e.id}`, e.name, typeOf(group, e.type_id)?.name)}</li>
                ))}
              </ul>
            </div>
          ))
        ))}
      <div className="flex flex-wrap gap-3">
        {newTab(`${buttonClasses("secondary")} gap-2`, `${list}/new`, t.newCard)}
        {newTab(`${buttonClasses("secondary")} gap-2`, list, t.allCards)}
      </div>
    </section>
  );
}
