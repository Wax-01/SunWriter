"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, DotsThreeVertical, Export, IdentificationCard, Info, ListChecks, MagnifyingGlass, SidebarSimple, TextAa, Trash, X } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { translateManuscriptError } from "@/i18n/manuscript-errors";
import { withoutScenesTexts } from "@/i18n/without-scenes";
import type { ApiError } from "@/i18n/auth-errors";
import { CHAPTER_NUMBERINGS, chapterLabels, chapterWords, spokenNumbering, type ChapterNumbering } from "@/lib/editor/chapter-label";
import { createChapterWithScene, createFirstScene, missingChapterText, setupPatch, type ChapterSetup } from "@/lib/library/new-chapter";
import { outcomeUnknown } from "@/lib/api/client";
import type { SceneSaver } from "@/lib/editor/autosave";
import { counterFigure, currentChapter, liveCounts } from "@/lib/editor/book-stats";
import { hasUnsupportedContent, prepareOverwrite, saveAsNewScene } from "@/lib/editor/conflict";
import { decideRecovery, liveTabs, TIMED_OUT, within } from "@/lib/editor/drafts";
import type { CaretAt } from "@/lib/editor/caret";
import { cleanSeparator, clipSeparator, cssString } from "@/lib/editor/separator";
import { rememberDemoSeparator } from "@/lib/demo/pending";
import { pdfSupports } from "@/lib/exports/pdf-glyphs";
import { mayTakeFocus } from "@/lib/editor/focus";
import {
  NO_FAILED_RENAMES, NO_PENDING_TITLES, settled, withFailure, withoutFailure, withPending, withTitles,
} from "@/lib/editor/renames";
import { createMentionStore } from "@/lib/editor/mention-store";
import { mentionedIds } from "@/lib/editor/mentions";
import { totalWords } from "@/lib/editor/pages";
import { addScene, flatScenes, initialSceneId, neighborAfterDelete, patchScene } from "@/lib/editor/outline";
import { entitiesApi } from "@/lib/entities/client";
import { moveTo, neighborsForMove } from "@/lib/editor/reorder";
import { cancelSheetFocus, requestSheetFocus } from "@/lib/editor/sheet-focus";
import { chapterStep, chapterTarget, partNames, startStep, welcomeAction } from "@/lib/editor/without-scenes";
import { manuscriptApi, type DocNode, type Outline, type Preferences, type ProjectPatch, type TitleStyle } from "@/lib/manuscript/client";
import { expand, opened, outsideSceneHref, REVEAL_PARAM } from "@/lib/editor/panel-view";
import { keepTargetFor, requestTarget } from "@/lib/search/target";
import { countWords, docToText } from "@/server/manuscript/content";
import { ConfirmDialog } from "../ConfirmDialog";
import { LanguageSwitcher } from "../LanguageSwitcher";
import { PaletteSwitcher } from "../PaletteSwitcher";
import { PaletteSync } from "../PaletteSync";
import { Menu, menuItemClasses } from "../Menu";
import { ThemeSwitcher } from "../ThemeSwitcher";
import { Toast } from "../Toast";
import { DemoNotice } from "@/components/demo/DemoNotice";
import { loginPath } from "@/lib/auth/next-path";
import { LogoutButton } from "../auth/LogoutButton";
import { SearchPanel } from "../search/SearchPanel";
import type { OpenResult } from "../search/SearchResults";
import { useSearch } from "../search/useSearch";
import { BookInfoDialog } from "./BookInfoDialog";
import { ChapterDescriptionDialog } from "./ChapterDescriptionDialog";
import { ChapterSetupDialog } from "./ChapterSetupDialog";
import { ChapterTitleDialog, type TitleChanges } from "./ChapterTitleDialog";
import { ConflictPanel } from "./ConflictPanel";
import { DocPreview } from "./DocPreview";
import { EntityPanel, type Activation } from "./EntityPanel";
import { ExportControl, type ExportHandle } from "./ExportControl";
import { MentionProvider, useMentionState } from "./mentions";
import { edgeTracking, PanelEdgeButton } from "./PanelEdgeButton";
import { paperClasses, SceneFlow, SceneSkeleton, type SceneText } from "./SceneFlow";
import { SaveStatus, useSaverState } from "./SaveStatus";
import { currentRegistry, getDraftStore, getRegistry, getTabId, isSignedOutElsewhere, leaveKeepingDrafts, onSceneSaved, onSignedOutChange } from "./session";
import { Sheet } from "./Sheet";
import { Structure, type Kind } from "./Structure";
import { TitleFormatDialog } from "./TitleFormatDialog";
import { TrashPanel } from "./TrashPanel";
import { WelcomeBox } from "./WelcomeBox";
import { keepFocus } from "../keep-focus";
import { usePanelView } from "./usePanelView";
import { WordCounter } from "./WordCounter";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Loaded =
  | { kind: "ready"; sceneId: string; chapterId: string; key: number; content: DocNode; saver: SceneSaver; readOnly: boolean }
  | { kind: "missing"; sceneId: string }
  /** El almacenamiento local no responde: no se sabe si hay copias, así que todavía no se puede escribir. */
  | { kind: "waiting"; sceneId: string; content: DocNode }
  | { kind: "error"; sceneId: string; error: ApiError };

type Target = { kind: Kind; id: string };
/** Dónde estaba la persona al pedir algo: al llegar la respuesta no se la saca de donde esté. */
type Asked = { typed: number; openId: string | null; from: Element | null };

const rowElement = (attribute: "data-row" | "data-row-head", id: string) => document.querySelector(`[${attribute}="${id}"]`);
const focusIsFree = (from?: { contains(node: Node | null): boolean } | null) => mayTakeFocus<Node>(document.activeElement, document.body, from);

export type EditorDict = Pick<Dictionary, "editor" | "entities" | "errors" | "leave" | "nav" | "projects" | "demo" | "chapterDialogs" | "withoutScenes"> & { newTab: string };

type EditorAppProps = {
  lang: Locale;
  userId: string;
  /** El nombre de la cuenta: el autor que puede ir en la portada de lo exportado. */
  userName: string;
  /** Con fecha, la cuenta es de demo y vence entonces. */
  demoExpiresAt: string | null;
  dict: EditorDict;
  initialOutline: Outline;
  initialPreferences: Preferences;
};

export function EditorApp({ lang, userId, userName, demoExpiresAt, dict, initialOutline, initialPreferences }: EditorAppProps) {
  const projectId = initialOutline.project.id;
  const searchParams = useSearchParams();
  const openId = searchParams.get("scene");

  const [outline, setOutline] = useState(initialOutline);
  /** El libro se escribe sin escenas: los textos cambian y la interfaz no las muestra (ADR 0023). */
  const without = outline.project.without_scenes;
  const localized = useMemo(() => (without ? withoutScenesTexts(dict) : dict), [without, dict]);
  const t = localized.editor;
  const errors = localized.errors;
  /** El botón del cuadro de bienvenida que está en marcha, y lo que falló. */
  const [starting, setStarting] = useState<"scenes" | "without" | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  /** Capítulos cuya primera escena se está creando: otra pulsación no crea una segunda. */
  const startingChapters = useRef(new Set<string>());
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [reloadCount, setReloadCount] = useState(0);
  const [words, setWords] = useState<{ sceneId: string; count: number } | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [view, setView] = useState<"structure" | "trash" | "search">("structure");
  const searching = view === "search";
  /** Cambia con cada salto a un resultado: la hoja ya abierta lo vuelve a mirar. */
  const [jumpTurn, setJumpTurn] = useState(0);
  const [font, setFont] = useState(initialPreferences.sheetFont);
  const [fontSize, setFontSize] = useState(initialPreferences.sheetFontSize);
  const [hideTitles, setHideTitles] = useState(initialPreferences.hideSceneTitles);
  const [autoDash, setAutoDash] = useState(initialPreferences.autoDash);
  const [wordScope, setWordScope] = useState(initialPreferences.wordCountScope);
  /** La ventana de información del libro está abierta. */
  const [bookInfo, setBookInfo] = useState(false);
  /** Se pidió un capítulo y antes hay que preguntar algo. `welcome`: lo pidió el cuadro, con ese modo. */
  const [setup, setSetup] = useState<{ asked: Asked; askNumbering: boolean; askDescription: boolean; welcome?: { without: boolean } } | null>(null);
  /** La ventana del formato de los títulos está abierta. */
  const [titleFormat, setTitleFormat] = useState(false);
  const [panelView, changePanelView] = usePanelView(projectId);
  /** La ventana de un capítulo que está abierta. */
  const [chapterDialog, setChapterDialog] = useState<{ kind: "title" | "description" | "removeDescription"; id: string } | null>(null);
  const [spaceOnly, setSpaceOnly] = useState(initialPreferences.spaceBetweenScenes);
  /** Lo escrito en el campo del separador; la hoja usa ya su versión limpia. */
  const [separatorDraft, setSeparatorDraft] = useState(initialPreferences.sceneSeparator);
  const separator = cleanSeparator(separatorDraft);
  /** El último separador enviado a la cuenta. */
  const savedSeparator = useRef(initialPreferences.sceneSeparator);
  const [collapsed, setCollapsed] = useState(initialPreferences.structurePanelCollapsed);
  /** Solo en pantallas estrechas: el panel empieza cerrado y no se guarda en la cuenta. */
  const [overlay, setOverlay] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Target | null>(null);
  const [undo, setUndo] = useState<(Target & { reopen: string | null; takeFocus: boolean }) | null>(null);
  const [resolving, setResolving] = useState(false);
  /** Títulos que no se pudieron guardar: lo escrito sigue a mano hasta que se guarden o se descarten. */
  const [failedRenames, setFailedRenames] = useState(NO_FAILED_RENAMES);
  /** Títulos escritos que aún no confirmó el servidor: se enseñan ya, encima de la estructura. */
  const [pendingTitles, setPendingTitles] = useState(NO_PENDING_TITLES);
  /** Escenas con el borrado en camino: no se puede escribir en ellas, porque ese texto se perdería. */
  const [locked, setLocked] = useState<ReadonlySet<string>>(new Set());
  /** Lo leído de cada escena, para mostrarlas seguidas. */
  const [texts, setTexts] = useState<Readonly<Record<string, SceneText>>>({});
  const [toolbar, setToolbar] = useState<HTMLElement | null>(null);
  const signedOut = useSyncExternalStore(onSignedOutChange, isSignedOutElsewhere, () => false);
  const [mentionStore] = useState(() => createMentionStore(entitiesApi, projectId, initialPreferences.highlightMentions));
  const mentionState = useMentionState(mentionStore);
  /** Las menciones de la escena abierta. */
  const [mentions, setMentions] = useState<{ sceneId: string; ids: string[] } | null>(null);
  /** La última mención pulsada (`n` distingue dos pulsaciones) y cuántas veces se pidió de nuevo la ficha a la vista. */
  const [entity, setEntity] = useState<{ activation: Activation | null; turn: number }>({ activation: null, turn: 0 });
  const [entityCollapsed, setEntityCollapsed] = useState(initialPreferences.entityPanelCollapsed);
  /** Como `overlay`, para el panel de la ficha. */
  const [entityOverlay, setEntityOverlay] = useState(false);
  const entityToggle = useRef<HTMLButtonElement>(null);
  const entityPanel = useRef<HTMLDivElement>(null);
  /** Adónde vuelve el foco al cerrar el panel de la ficha superpuesto. */
  const returnFocus = useRef<HTMLElement | null>(null);

  const router = useRouter();
  const searchInput = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  /** Adónde vuelve el foco al cerrar la búsqueda. */
  const searchReturn = useRef<HTMLElement | { row: string } | null>(null);
  const dashHint = useId();
  const separatorId = useId();
  const loadKey = useRef(0);
  const changes = useRef<Promise<unknown>>(Promise.resolve());
  /** Creaciones de las que no se sabe si llegaron, y si falta ver la estructura tras un cambio así. */
  const unknownCount = useRef(0);
  const staleOutline = useRef(false);
  const deleting = useRef(new Set<string>());
  /** Los títulos fallidos al día: «Reintentar» lee el suyo cuando le toca, no cuando se pulsó. */
  const failedRenamesNow = useRef(NO_FAILED_RENAMES);
  const pendingTitlesNow = useRef(NO_PENDING_TITLES);
  const renameTurn = useRef(0);
  /** Se entró en una escena desde el texto: dónde dejar el cursor cuando su hoja esté lista. */
  const entry = useRef<{ sceneId: string; at: CaretAt } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  /** Cambios hechos en la hoja, para saber si se siguió escribiendo mientras llegaba una respuesta. */
  const typed = useRef(0);
  const openIdNow = useRef(openId);
  /** La última estructura, para lo que espera turno en la fila: la de quien pulsó puede estar ya vieja. */
  const outlineNow = useRef(initialOutline);
  const mobileToggle = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const exporting = useRef<ExportHandle>(null);
  const menuBox = useRef<HTMLSpanElement>(null);
  const [exportActive, setExportActive] = useState(false);
  /** Cambios de estructura que no se pudieron hacer, para no exportar sin avisar. */
  const changeFailures = useRef(0);

  // Lo que se cargó de otra escena no se muestra: mientras llega la abierta se ve el esqueleto.
  const current = loaded && loaded.sceneId === openId ? loaded : null;
  const ready = current?.kind === "ready" ? current : null;
  const saver = ready?.saver ?? null;
  const save = useSaverState(saver);

  useLayoutEffect(() => {
    openIdNow.current = openId;
  }, [openId]);

  useLayoutEffect(() => {
    outlineNow.current = outline;
  }, [outline]);

  const explain = useCallback((error: ApiError) => translateManuscriptError(errors, error), [errors]);

  const reloadOutline = useCallback(async () => {
    const result = await manuscriptApi.getOutline(projectId);
    if (result.ok) {
      outlineNow.current = result.data; // lo siguiente de la fila la lee antes de que se pinte
      setOutline(result.data);
      staleOutline.current = false;
    } else if (result.error.status === 404) window.location.reload(); // el libro ya no existe
    else setNotice(explain(result.error));
    return result.ok;
  }, [projectId, explain]);

  /** Un cambio sin respuesta clara pudo ocurrir: antes de repetir nada hay que ver la estructura de verdad. */
  function failed(error: ApiError, creating = false, say: (message: string) => void = setNotice) {
    changeFailures.current++;
    if (outcomeUnknown(error)) {
      if (creating) unknownCount.current++; // solo repetir una creación duplicaría algo
      staleOutline.current = true;
    }
    say(explain(error));
  }

  // Los cambios de estructura van en fila: si no, la recarga de uno puede leer antes de que se guarde el anterior
  // y dejar a la vista un título o un orden viejos.
  const inOrder = useCallback((change: () => Promise<unknown>) => {
    setNotice(null); // el aviso anterior ya no viene al caso
    changes.current = changes.current.then(change).catch(() => {});
  }, []);

  /** Una restauración, en la fila de los cambios de estructura: exportar la espera. false: no se pudo. */
  const queueRestore = useCallback((restore: () => Promise<boolean>) => {
    const done = changes.current.then(restore).then(
      (restored) => {
        if (!restored) changeFailures.current++;
      },
      () => void changeFailures.current++,
    );
    changes.current = done;
    return done;
  }, []);

  // --- URL -------------------------------------------------------------------------------
  // La escena abierta vive en `?scene=`: recargar, atrás y adelante funcionan sin volver a pedir la página.
  const select = useCallback((sceneId: string | null, mode: "push" | "replace" = "push") => {
    const url = sceneId ? `?scene=${sceneId}` : window.location.pathname;
    window.history[mode === "push" ? "pushState" : "replaceState"](null, "", url);
  }, []);

  useEffect(() => {
    if (openId || !window.location.pathname.endsWith(`/projects/${projectId}`)) return;
    const first = initialSceneId(outline);
    if (!first) return;
    // Esta la abre el editor, no la persona: no expande un capítulo que dejó contraído.
    changePanelView((view) => ({ ...view, scene: first }));
    select(first, "replace");
  }, [openId, outline, projectId, select, changePanelView]);

  // Al abrir una escena (desde la búsqueda, el texto, atrás y adelante o al crearla) se expande su capítulo.
  const revealed = useRef<string | null>(null);
  const fromOutside = searchParams.has(REVEAL_PARAM);
  useEffect(() => {
    if (!openId || (!fromOutside && revealed.current === openId)) return;
    const chapter = outline.chapters.find((c) => c.scenes.some((s) => s.id === openId));
    if (!chapter) return;
    revealed.current = openId;
    changePanelView((view) => opened(view, chapter.id, openId, fromOutside));
    if (fromOutside) select(openId, "replace"); // atendida: se quita de la dirección
  }, [openId, fromOutside, outline, select, changePanelView]);

  const rememberText = useCallback((sceneId: string, text: SceneText) => setTexts((all) => ({ ...all, [sceneId]: text })), []);
  /** Lo leído de esas escenas ya no vale: si vuelven a verse, se piden de nuevo. */
  const forgetTexts = (ids: readonly string[]) =>
    setTexts((all) => Object.fromEntries(Object.entries(all).filter(([id]) => !ids.includes(id))));

  /** Escribir en otra escena desde el propio texto. No es navegar: no llena de pasos el botón «atrás». */
  function enter(sceneId: string, at: CaretAt) {
    if (sceneId === openId || locked.has(sceneId)) return;
    entry.current = { sceneId, at };
    select(sceneId, "replace");
  }

  const takeEntry = useCallback((): CaretAt | null => {
    const wanted = entry.current;
    entry.current = null;
    if (!wanted || wanted.sceneId !== openIdNow.current) return null;
    // Pulsar en el texto deja el foco en `main`, que lo contiene: ahí todavía no está en otro sitio.
    const main = document.getElementById("main");
    return focusIsFree({ contains: (node) => node === main || node === scroller.current }) ? wanted.at : null;
  }, []);

  // Al abrir una escena desde la estructura (o con atrás y adelante) se lleva a la vista; si se entró desde el texto, ya lo está.
  useEffect(() => {
    if (!openId || entry.current?.sceneId === openId) return;
    entry.current = null;
    document.querySelector(`[data-flow-scene="${CSS.escape(openId)}"]`)?.scrollIntoView({ block: "start" });
  }, [openId]);

  const hasConflict = save.conflict !== null;
  useEffect(() => {
    if (hasConflict) document.querySelector("[data-conflict]")?.scrollIntoView({ block: "start" });
  }, [hasConflict]);

  // --- Abrir la escena -------------------------------------------------------------------
  useEffect(() => {
    if (!openId) return;
    const registry = getRegistry(userId);
    const store = getDraftStore();
    let cancelled = false;
    const show = (scene: SceneSaver, chapterId: string, content: DocNode) => {
      setLoaded({
        kind: "ready",
        sceneId: openId,
        chapterId,
        key: ++loadKey.current,
        saver: scene,
        content,
        readOnly: hasUnsupportedContent(content),
      });
      rememberText(openId, { content, version: scene.version() });
      setWords({ sceneId: openId, count: countWords(docToText(content)) });
      setMentions({ sceneId: openId, ids: mentionedIds(content) });
    };

    async function open(sceneId: string) {
      const scene = UUID.test(sceneId) ? await manuscriptApi.getScene(sceneId) : null;
      if (cancelled) return;
      // Con texto sin confirmar, o confirmado después de esta lectura, manda lo que hay en memoria.
      const known = registry.newerThan(sceneId, scene?.ok ? scene.data.version : Infinity);
      if (known) return show(known, scene?.ok ? scene.data.chapter_id : "", known.content()!);
      if (!scene) return setLoaded({ kind: "missing", sceneId });
      if (!scene.ok) {
        if (scene.error.status === 404) return setLoaded({ kind: "missing", sceneId });
        return setLoaded({ kind: "error", sceneId, error: scene.error });
      }
      const server = scene.data;
      if (server.project_id !== projectId) return setLoaded({ kind: "missing", sceneId });

      // Sin almacenamiento (modo privado) no hay copias. Si tarda, no se sabe: se avisa y se sigue esperando.
      const reading = Promise.all([store.listForUser(userId).catch(() => []), liveTabs()]);
      let read = await within(reading);
      if (cancelled) return;
      if (read === TIMED_OUT) {
        setLoaded({ kind: "waiting", sceneId, content: server.content });
        read = await reading;
        if (cancelled) return;
      }
      const [drafts, live] = read;
      const meanwhile = registry.newerThan(sceneId, server.version);
      if (meanwhile) return show(meanwhile, server.chapter_id, meanwhile.content()!);

      const tab = getTabId();
      const recovery = decideRecovery(
        drafts.filter((d) => d.sceneId === sceneId && (d.tabId === tab || !live.has(d.tabId))),
        server,
      );
      const created = registry.create(sceneId, server.version);
      let content = server.content;
      const remove = (key: string) => void store.remove(key).catch(() => {});
      for (const old of recovery.obsolete) remove(old.key);
      if (recovery.action !== "none") {
        const { draft } = recovery;
        content = draft.content;
        let written: Promise<boolean>;
        if (recovery.action === "recover") {
          created.change(() => draft.content);
          written = created.flushDraft();
          void created.flush();
        } else {
          written = created.openConflict(draft.content, draft.baseVersion, { content: server.content, version: server.version }, draft.copy);
        }
        // La copia vieja se borra solo si consta que se escribió la nueva.
        void written.then((done) => done && draft.tabId !== tab && remove(draft.key));
      }
      if (!cancelled) show(created, server.chapter_id, content);
    }
    open(openId).catch(() => {
      if (!cancelled) setLoaded({ kind: "error", sceneId: openId, error: { status: 0, code: "unknown" } });
    });

    return () => {
      cancelled = true;
      const leaving = registry.get(openId);
      void leaving?.flushDraft();
      void leaving?.flush();
    };
  }, [openId, userId, projectId, reloadCount, rememberText]);

  useEffect(
    () =>
      onSceneSaved((sceneId, saved) => {
        // Sin la lista de ignoradas (un guardado propio confirmado al leer la escena) se piden las fichas.
        if (saved.ignoredMentions) mentionStore.addIgnored(saved.ignoredMentions);
        else void mentionStore.reload();
        setOutline((o) =>
          patchScene(o, sceneId, { version: saved.version, word_count: saved.wordCount, updated_at: new Date().toISOString() }),
        );
      }),
    [mentionStore],
  );

  // Las fichas se piden al abrir el libro y al volver a la pestaña: pudieron cambiar en otra parte.
  useEffect(() => {
    void mentionStore.reload();
    const onVisible = () => document.visibilityState === "visible" && void mentionStore.reload();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [mentionStore]);

  // Next conserva oculta la página al salir: al volver se pide la estructura de nuevo, y no quedan diálogos abiertos.
  // Por una referencia: `reloadOutline` cambia con el idioma de los errores (el modo del libro), y eso no es volver.
  const reloadNow = useRef(reloadOutline);
  useLayoutEffect(() => {
    reloadNow.current = reloadOutline;
  }, [reloadOutline]);
  const shownBefore = useRef(false);
  useEffect(() => {
    if (shownBefore.current) void reloadNow.current();
    shownBefore.current = true;
  }, []);
  useLayoutEffect(
    () => () => {
      setConfirm(null);
      setUndo(null);
      setOverlay(false);
      setEntityOverlay(false);
      setNotice(null);
      setBookInfo(false);
      setTitleFormat(false);
      setSetup(null);
      setChapterDialog(null);
      setStartError(null);
      mentionStore.resetHighlightSelection();
    },
    [mentionStore],
  );

  // --- Panel -----------------------------------------------------------------------------
  const closeOverlay = useCallback(() => {
    setOverlay(false);
    mobileToggle.current?.focus();
  }, []);

  const closeEntityOverlay = useCallback(() => {
    setEntityOverlay(false);
    const back = returnFocus.current;
    if (back?.isConnected && back !== document.body) back.focus();
    else entityToggle.current?.focus();
  }, []);

  useEffect(() => {
    if (!overlay && !entityOverlay) return;
    function onKeyDown(event: KeyboardEvent) {
      // Un menú o un diálogo abiertos se quedan con su Escape.
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector(":popover-open, dialog[open]")) return;
      // Los botones de estrecho no se ven donde el panel es fijo: ahí Escape no hace nada.
      if (entityOverlay && entityToggle.current?.offsetParent) closeEntityOverlay();
      else if (overlay && mobileToggle.current?.offsetParent) closeOverlay();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [overlay, closeOverlay, entityOverlay, closeEntityOverlay]);

  // --- Búsqueda --------------------------------------------------------------------------
  const search = useSearch({
    projectId,
    seriesId: initialOutline.project.series_id,
    savePending: async () => {
      if (saver?.getState().dirty) await saver.upToNow()();
    },
  });

  function openSearch() {
    const focused = document.activeElement as HTMLElement | null;
    // Desde la estructura se recuerda la fila: sus botones desaparecen al pintarse la búsqueda.
    const row = panel.current?.contains(focused) ? focused?.closest("[data-row]")?.getAttribute("data-row") : null;
    searchReturn.current = !panel.current?.contains(focused) ? focused : row ? { row } : null;
    setView("search");
    showOverlay(true);
    requestAnimationFrame(() => searchInput.current?.focus());
  }

  function closeSearch() {
    requestTarget(null);
    setView("structure");
    const back = searchReturn.current;
    const row = back && "row" in back ? back.row : null;
    // En estrecho, volver a una fila necesita el panel a la vista.
    if (!row) setOverlay(false);
    // Si la persona está escribiendo (saltó a un resultado), el foco se queda donde está.
    const focused = document.activeElement;
    if (focused && focused !== document.body && !panel.current?.contains(focused) && focused !== searchButton.current) return;
    requestAnimationFrame(() => {
      const element = back && "row" in back ? rowElement("data-row-head", back.row)?.querySelector<HTMLElement>("[data-row-main]") : back;
      if (element?.isConnected && element !== document.body && element.checkVisibility()) element.focus();
      else searchButton.current?.focus();
    });
  }

  /** «Volver a la estructura»: el panel sigue abierto y se queda con el foco, porque el botón desaparece. */
  function backFromSearch() {
    requestTarget(null);
    setView("structure");
    panel.current?.focus();
  }

  /** En estrecho la búsqueda puede estar elegida pero cerrada. */
  const searchVisible = () => searching && (overlay || !mobileToggle.current?.offsetParent);

  // El atajo y Escape. Se lee lo último por una referencia: el escuchador se pone una vez.
  const searchKeys = useRef<(event: KeyboardEvent) => void>(() => {});
  useLayoutEffect(() => {
    searchKeys.current = (event) => {
      if (event.isComposing || document.querySelector("dialog[open]")) return;
      if ((event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        if (searchVisible()) searchInput.current?.focus();
        else openSearch();
        return;
      }
      // Un menú abierto, el buscador de `@` y la ficha superpuesta se quedan con su Escape.
      if (event.key !== "Escape" || !searching || document.querySelector(":popover-open, .sheet-text[aria-controls]")) return;
      if (entityOverlay && entityToggle.current?.offsetParent) return;
      event.preventDefault();
      closeSearch();
    };
  });
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => searchKeys.current(event);
    // En la fase de captura: en el texto, el editor consume Escape antes de que llegue al documento.
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => keepTargetFor(openId), [openId]);

  /** Abre una escena de este libro o de otro de la saga; con `target`, en su coincidencia. */
  const openResult: OpenResult = async (bookId, sceneId, target) => {
    if (bookId !== projectId) {
      // La copia local antes de salir; el guardado sigue en marcha fuera de la pantalla.
      await saver?.flushDraft();
      void saver?.flush();
      requestTarget(target);
      return router.push(outsideSceneHref(lang, bookId, sceneId));
    }
    if (locked.has(sceneId)) return;
    requestTarget(target);
    setJumpTurn((n) => n + 1);
    // También si ya estaba abierta, con su capítulo contraído.
    const chapter = outline.chapters.find((c) => c.scenes.some((s) => s.id === sceneId));
    if (chapter) changePanelView((view) => expand(view, chapter.id));
    // La abierta no cambia de dirección: se lleva a la vista aquí. Con coincidencia, la hoja la centra después.
    if (sceneId === openId) document.querySelector(`[data-flow-scene="${CSS.escape(sceneId)}"]`)?.scrollIntoView({ block: "start" });
    else {
      entry.current = null;
      select(sceneId);
    }
    if (overlay && mobileToggle.current?.offsetParent) {
      setOverlay(false);
      document.getElementById("main")?.focus();
    }
  };

  /** Desde las apariciones de una ficha: sin nada que resaltar. */
  function openScene(bookId: string, sceneId: string) {
    // Donde la ficha tapa el texto, se cierra para dejar ver la escena.
    if (entityOverlay && entityToggle.current?.offsetParent) {
      setEntityOverlay(false);
      document.getElementById("main")?.focus();
    }
    void openResult(bookId, sceneId, null);
  }

  async function savePreference(patch: Partial<Preferences>) {
    const result = await manuscriptApi.updatePreferences(patch);
    if (!result.ok) setNotice(explain(result.error));
  }

  /** El separador se guarda al salir del campo, con Intro o al cerrar el menú. */
  async function saveSeparator() {
    setSeparatorDraft(separator);
    const previous = savedSeparator.current;
    if (separator === previous) return;
    savedSeparator.current = separator;
    const result = await manuscriptApi.updatePreferences({ sceneSeparator: separator });
    if (result.ok) return;
    savedSeparator.current = previous; // el próximo intento lo vuelve a enviar
    setNotice(explain(result.error));
  }

  // De una demo vencida no quedan preferencias: el separador se recuerda aquí para copiar su texto (ADR 0015).
  useEffect(() => {
    if (demoExpiresAt) rememberDemoSeparator(() => window.localStorage, userId, separator);
  }, [demoExpiresAt, userId, separator]);

  /** Cambia el resaltado y, si cambió «todas», lo guarda en la cuenta. */
  function changeHighlight(change: () => void) {
    const before = mentionStore.getState().highlight.all;
    change();
    const after = mentionStore.getState().highlight.all;
    if (before !== after) void savePreference({ highlightMentions: after });
  }

  function togglePanel() {
    setCollapsed(!collapsed);
    setView("structure");
    void savePreference({ structurePanelCollapsed: !collapsed });
  }

  /** Los dos paneles superpuestos nunca están abiertos a la vez. */
  function showOverlay(open: boolean) {
    setOverlay(open);
    if (open) setEntityOverlay(false);
  }

  function toggleOverlay() {
    setView("structure");
    showOverlay(!overlay);
    if (!overlay) requestAnimationFrame(() => panel.current?.focus());
  }

  function showEntityOverlay() {
    // Con la ficha ya abierta el foco está dentro de ella: se conserva el sitio de donde se vino.
    const focused = document.activeElement as HTMLElement | null;
    // Lo de la estructura superpuesta se oculta ahora mismo: no sirve para volver, se usa el botón de la ficha.
    if (!entityPanel.current?.contains(focused)) returnFocus.current = overlay && panel.current?.contains(focused) ? null : focused;
    setOverlay(false);
    setEntityOverlay(true);
    requestAnimationFrame(() => entityPanel.current?.focus());
  }

  function toggleEntityPanel() {
    setEntityCollapsed(!entityCollapsed);
    if (entityCollapsed) setEntity((e) => ({ ...e, turn: e.turn + 1 }));
    void savePreference({ entityPanelCollapsed: !entityCollapsed });
  }

  function toggleEntityOverlay() {
    if (entityOverlay) return closeEntityOverlay();
    setEntity((e) => ({ ...e, turn: e.turn + 1 }));
    showEntityOverlay();
  }

  // Desde un botón de borde el foco pasa al panel, porque el botón desaparece. En estrecho ya lo hacen los de la barra.
  function openPanelFromEdge() {
    togglePanel();
    requestAnimationFrame(() => panel.current?.focus());
  }

  function openEntityPanelFromEdge() {
    toggleEntityPanel();
    requestAnimationFrame(() => entityPanel.current?.focus());
  }

  // Activar una mención. Se lee lo último por una referencia: el editor guarda la función con la que se montó.
  const activateNow = useRef<(id: string) => void>(() => {});
  useLayoutEffect(() => {
    activateNow.current = (id) => {
      setEntity((e) => ({ activation: { id, n: (e.activation?.n ?? 0) + 1 }, turn: e.turn + 1 }));
      // Donde tapa el texto, el foco pasa al panel; donde es fijo, sigue en el texto.
      if (entityToggle.current?.offsetParent) showEntityOverlay();
      else if (entityCollapsed) toggleEntityPanel();
    };
  });
  const activate = useCallback((id: string) => activateNow.current(id), []);

  // --- Estructura ------------------------------------------------------------------------
  /** Lo que se ve: la estructura con los títulos en camino. */
  const shownOutline = withTitles(outline, pendingTitles);
  const numbering = shownOutline.project.chapter_numbering;
  // Van dentro de frases y nombres accesibles, donde un «1» suelto no se entiende.
  const chapterNames = chapterLabels(shownOutline.chapters, spokenNumbering(numbering), chapterWords(t.structure));
  const parts = without ? partNames(shownOutline.chapters, chapterNames, t.sheet.part) : null;
  /** Cómo se nombra una escena: por su título o, sin escenas, por su capítulo. */
  const sceneTitle = (id: string) =>
    parts?.get(id) ?? (flatScenes(shownOutline).find((s) => s.id === id)?.title || t.structure.untitledScene);
  const targetTitle = ({ kind, id }: Target) =>
    kind === "scene" ? sceneTitle(id) : (chapterNames.get(id) ?? t.structure.untitledChapter);
  const dialogChapter = chapterDialog && shownOutline.chapters.find((c) => c.id === chapterDialog.id);
  const scenesOf = ({ kind, id }: Target) =>
    kind === "scene" ? [id] : (outline.chapters.find((c) => c.id === id)?.scenes.map((s) => s.id) ?? []);

  /**
   * Crear no se puede repetir sin más: si desde que se pidió hubo una creación de la que no se sabe nada, o la estructura a
   * la vista puede estar vieja, se recarga y se deja que la persona mire antes de volver a pedirlo.
   */
  function create(run: () => Promise<unknown>) {
    const askedAt = unknownCount.current;
    inOrder(async () => {
      if (!staleOutline.current && askedAt === unknownCount.current) return run();
      if (await reloadOutline()) setNotice(t.structure.checkFirst);
    });
  }

  const askedNow = (): Asked => ({ typed: typed.current, openId: openIdNow.current, from: document.activeElement });
  /** false si desde `asked` se escribió en la hoja o se pasó a otra escena: entonces no se cambia de escena. */
  // Sin escena abierta al pedirlo no hay de dónde sacarla (y la primera de un libro se abre sola).
  const stayedPut = (asked: Asked) =>
    typed.current === asked.typed && (asked.openId === null || openIdNow.current === asked.openId);

  async function createChapter(asked: Asked, chosen?: ChapterSetup) {
    const patch = chosen ? setupPatch(chosen) : null;
    if (patch) {
      const saved = await manuscriptApi.updateProject(projectId, patch);
      if (!saved.ok) {
        failed(saved.error);
        return reloadOutline();
      }
    }
    const result = await manuscriptApi.createChapter(projectId, chosen?.description, chosen?.title);
    if (!result.ok) {
      failed(result.error, true);
      return reloadOutline();
    }
    // Sin escenas, el capítulo nace con dónde escribir. Si falla, se crea al entrar en él.
    let sceneFailed = false;
    if (outlineNow.current.project.without_scenes) {
      const first = await createFirstScene(manuscriptApi, result.data.id);
      if (first.kind !== "ready") {
        sceneFailed = true;
        failed(first.error, first.kind === "unknown");
      }
    }
    staleOutline.current = true; // ya existe: si la recarga falla, hay que verlo antes de crear otra cosa
    await reloadOutline();
    // El aviso de que se añadió no debe tapar el del fallo.
    if (!stayedPut(asked)) return sceneFailed ? undefined : setNotice(t.structure.chapterAdded);
    // Si ya se está escribiendo otro título, o la persona está en otra parte, no se le quita el foco.
    // Si la ventana ya ofreció el título, no se vuelve a pedir en la estructura.
    if (chosen?.title === undefined && focusIsFree(asked.from)) setEditingId((current) => current ?? result.data.id);
  }

  /** Primero se pregunta lo que toque; si no hay nada que preguntar, el capítulo se crea ya. */
  function requestChapter() {
    const asked = askedNow();
    const askNumbering = outline.project.chapter_numbering === null && outline.chapters.length === 0;
    const askDescription = outline.project.ask_chapter_description;
    if (askNumbering || askDescription) return setSetup({ asked, askNumbering, askDescription });
    create(() => createChapter(asked));
  }

  // --- Empezar a escribir ----------------------------------------------------------------
  /**
   * Pide el cursor para una hoja que todavía no está. Al montarse solo lo toma si la persona sigue donde lo pidió
   * (`from`, el texto o ninguna parte): si no, lo que esté tecleando acabaría en el manuscrito.
   */
  function requestFocusOn(sceneId: string, from: Element | null) {
    requestSheetFocus(sceneId, () => {
      const main = document.getElementById("main");
      return focusIsFree({ contains: (node) => node === from || node === main || node === scroller.current });
    });
  }

  const sheetText = (sceneId: string) => document.querySelector<HTMLElement>(`[data-flow-scene="${sceneId}"] [role="textbox"]`);

  /** Lleva a una escena con el cursor en la hoja, salvo que la persona esté ya en otra cosa. false: no se la llevó. */
  async function goToSheet(sceneId: string, asked: Asked) {
    // Ya abierta (por lo que iba delante en la fila): su hoja no se vuelve a montar.
    if (openIdNow.current === sceneId) {
      if (focusIsFree(asked.from)) sheetText(sceneId)?.focus();
      return true;
    }
    const stayed = stayedPut(asked);
    // Se pide antes de recargar: la hoja puede montarse en cuanto llegue la estructura.
    if (stayed && focusIsFree(asked.from)) requestFocusOn(sceneId, asked.from);
    await reloadOutline();
    if (stayed && stayedPut(asked)) {
      select(sceneId, "replace");
      return true;
    }
    cancelSheetFocus(sceneId);
    return false;
  }

  async function openCreated(sceneId: string, asked: Asked) {
    staleOutline.current = true; // ya existe: si la recarga falla, hay que verlo antes de crear otra cosa
    if (!(await goToSheet(sceneId, asked))) setNotice(t.structure.sceneAdded);
  }

  /** El botón del cuadro: lo que falte para tener dónde escribir, y antes el modo si se pidió. */
  async function start(asked: Asked, withoutScenes: boolean, chosen?: ChapterSetup) {
    const { chapters, project } = outlineNow.current;
    const step = startStep(chapters);
    const extra = withoutScenes ? { withoutScenes: true } : undefined;
    // Los errores, en las palabras del modo en que va a quedar el libro.
    const shown = withoutScenes || project.without_scenes ? withoutScenesTexts(dict) : dict;
    const say = (error: ApiError) => () => setStartError(translateManuscriptError(shown.errors, error));
    let result;
    if (step.kind === "chapter") result = await createChapterWithScene(manuscriptApi, projectId, chosen, extra);
    else {
      // El capítulo ya está: de lo pedido queda lo del libro.
      const patch = { ...(chosen ? setupPatch(chosen) : null), ...extra };
      let changed = false;
      if (Object.keys(patch).length > 0) {
        const saved = await manuscriptApi.updateProject(projectId, patch);
        if (!saved.ok) {
          failed(saved.error, false, say(saved.error));
          return reloadOutline();
        }
        changed = true;
      }
      // Lo escrito en la ventana no se pierde: va al capítulo que ya se había creado, en lo que no tenga.
      const first = chapters[0];
      const missing = missingChapterText(first, chosen);
      if (missing) {
        const saved = await manuscriptApi.updateChapter(first.id, missing);
        if (saved.ok) changed = true;
        else failed(saved.error);
      }
      if (step.kind === "open") {
        // Si la escena ya es la abierta, ir a ella no recarga: lo guardado no se vería.
        if (changed) {
          // Sin escenas, el campo del título de una escena desaparece: se cierra su edición antes de ir a la hoja.
          if (withoutScenes) {
            setEditingId((current) => (outlineNow.current.chapters.some((c) => c.id === current) ? current : null));
          }
          staleOutline.current = true;
          await reloadOutline();
        }
        return goToSheet(step.sceneId, asked);
      }
      result = await createFirstScene(manuscriptApi, step.chapterId);
    }
    if (result.kind === "ready") return openCreated(result.sceneId, asked);
    const { kind, error } = result;
    // Algo quedó guardado: antes de repetir hay que verlo.
    if (kind === "missing_scene" || (result.kind === "not_created" && result.bookSaved)) staleOutline.current = true;
    failed(error, kind === "unknown", () => {
      const message = translateManuscriptError(shown.errors, error);
      setStartError(kind === "missing_scene" ? fill(shown.editor.welcome.missingScene, { message }) : message);
    });
    await reloadOutline();
  }

  /**
   * Los botones del cuadro se deshabilitan mientras tanto. Si el cuadro sigue al terminar, el foco vuelve al pulsado
   * o, si ya no está («Escribir sin escenas» con el modo cambiado), al que queda.
   */
  function restoreStartFocus(pressed: HTMLElement | null) {
    // Un fotograma: ya se ve qué botones quedan.
    requestAnimationFrame(() => keepFocus(pressed?.isConnected ? pressed : document.querySelector<HTMLElement>("[data-welcome] button"))());
  }

  function queueStart(asked: Asked, withoutScenes: boolean, chosen?: ChapterSetup) {
    setStarting(withoutScenes || without ? "without" : "scenes");
    create(() => start(asked, withoutScenes, chosen));
    changes.current = changes.current.then(() => {
      setStarting(null);
      restoreStartFocus(asked.from as HTMLElement | null);
    });
  }

  function requestStart(withoutScenes: boolean) {
    const asked = askedNow();
    setStartError(null);
    // Se pregunta lo mismo que con «Nuevo capítulo», y solo si se va a crear uno.
    if (welcomeAction(outline.chapters)?.kind === "chapter") {
      const askNumbering = outline.project.chapter_numbering === null;
      const askDescription = outline.project.ask_chapter_description;
      if (askNumbering || askDescription) return setSetup({ asked, askNumbering, askDescription, welcome: { without: withoutScenes } });
    }
    queueStart(asked, withoutScenes);
  }

  /** Sin escenas: entrar a escribir en un capítulo. Si todavía no tiene dónde, se crea ahora. */
  function writeInChapter(chapterId: string) {
    const chapter = outline.chapters.find((c) => c.id === chapterId);
    if (!chapter) return;
    const target = chapterTarget(chapter, openId);
    if (target) {
      if (locked.has(target)) return;
      // Si su hoja ya está montada se le da el foco; si no, lo pide al montarse.
      if (target === openId) sheetText(target)?.focus();
      else {
        requestFocusOn(target, document.activeElement);
        select(target, "replace");
      }
      // Se muestra el capítulo desde su título.
      document.querySelector(`[data-flow-chapter="${chapterId}"]`)?.scrollIntoView({ block: "start" });
      return;
    }
    if (startingChapters.current.has(chapterId) || deleting.current.has(chapterId)) return;
    startingChapters.current.add(chapterId);
    const asked = askedNow();
    create(async () => {
      const step = chapterStep(outlineNow.current.chapters, chapterId);
      if (!step) return;
      if (step.kind === "open") return goToSheet(step.sceneId, asked);
      const result = await createFirstScene(manuscriptApi, chapterId);
      if (result.kind === "ready") return openCreated(result.sceneId, asked);
      failed(result.error, result.kind === "unknown");
      await reloadOutline();
    });
    changes.current = changes.current.then(() => void startingChapters.current.delete(chapterId));
  }

  function showProjectPatch(patch: ProjectPatch) {
    setOutline((o) => ({
      ...o,
      project: {
        ...o.project,
        chapter_numbering: patch.chapterNumbering ?? o.project.chapter_numbering,
        ask_chapter_description: patch.askChapterDescription ?? o.project.ask_chapter_description,
        without_scenes: patch.withoutScenes ?? o.project.without_scenes,
        // null es un cambio: quita el formato.
        title_font: patch.titleFont !== undefined ? patch.titleFont : o.project.title_font,
        title_size: patch.titleSize !== undefined ? patch.titleSize : o.project.title_size,
        title_align: patch.titleAlign !== undefined ? patch.titleAlign : o.project.title_align,
      },
    }));
  }

  /** Cambia un ajuste de capítulos del libro: se ve ya y se confirma al recargar. */
  function changeProject(patch: ProjectPatch) {
    showProjectPatch(patch);
    inOrder(async () => {
      const result = await manuscriptApi.updateProject(projectId, patch);
      if (!result.ok) failed(result.error);
      await reloadOutline();
      if (result.ok && patch.withoutScenes !== undefined) search.refresh();
    });
  }

  function saveDescription(id: string, description: string) {
    setChapterDialog(null);
    inOrder(async () => {
      const result = await manuscriptApi.updateChapter(id, { description });
      if (!result.ok) failed(result.error);
      await reloadOutline();
    });
  }

  function saveTitle(id: string, changes: TitleChanges) {
    setChapterDialog(null);
    forgetRename(id); // lo escrito aquí manda sobre un título que no se pudo guardar
    inOrder(async () => {
      const result = await manuscriptApi.updateChapter(id, changes);
      if (!result.ok) failed(result.error);
      await reloadOutline();
    });
  }

  function closeTitleFormat() {
    setTitleFormat(false);
    // La abrió un botón del menú, que ya no está: el foco vuelve al menú.
    requestAnimationFrame(() => menuButton()?.focus());
  }

  function saveTitleFormat(style: TitleStyle) {
    closeTitleFormat();
    changeProject(style);
  }

  async function createScene(chapterId: string, asked: Asked) {
    const result = await manuscriptApi.createScene(chapterId);
    if (!result.ok) {
      failed(result.error, true);
      return reloadOutline();
    }
    changePanelView((view) => expand(view, chapterId));
    // Lo que devolvió la creación basta para enseñarla ya; la estructura se confirma después, sin salir de la fila.
    setOutline((o) => addScene(o, result.data));
    if (stayedPut(asked)) {
      const free = focusIsFree(asked.from); // antes de cambiar de escena, que quita la hoja
      select(result.data.id);
      if (free) setEditingId((current) => current ?? result.data.id);
    } else setNotice(t.structure.sceneAdded);
    await reloadOutline();
  }

  const forgetRename = (id: string) => {
    failedRenamesNow.current = withoutFailure(failedRenamesNow.current, id);
    setFailedRenames(failedRenamesNow.current);
  };

  const keepPending = (next: typeof NO_PENDING_TITLES) => {
    pendingTitlesNow.current = next;
    setPendingTitles(next);
  };

  /** El título se ve ya, aunque el envío tenga que esperar su turno. Devuelve cuál es. */
  function showTitle(kind: Kind, id: string, title: string) {
    const turn = ++renameTurn.current;
    keepPending(withPending(pendingTitlesNow.current, id, { kind, title, turn }));
    return turn;
  }

  async function rename(kind: Kind, id: string, title: string, turn: number) {
    const retitle = (o: Outline) =>
      kind === "scene"
        ? patchScene(o, id, { title })
        : { ...o, chapters: o.chapters.map((c) => (c.id === id ? { ...c, title } : c)) };
    const result = await (kind === "scene" ? manuscriptApi.renameScene(id, title) : manuscriptApi.renameChapter(id, title));
    if (result.ok) {
      setOutline(retitle);
      forgetRename(id);
    } else if (outcomeUnknown(result.error)) staleOutline.current = true;
    // Con un título posterior de la misma fila en camino, manda ese: ni se avisa ni se reabre con el viejo.
    const superseded = pendingTitlesNow.current.get(id)?.turn !== turn;
    // Si falló deja de verse: no se enseña como guardado lo que no consta.
    keepPending(settled(pendingTitlesNow.current, id, turn));
    if (!result.ok && !superseded) {
      // El campo se reabre una vez, si la persona sigue en la fila y no escribe otro título; el aviso se queda siempre.
      if (!failedRenamesNow.current.has(id) && focusIsFree(rowElement("data-row-head", id))) {
        setEditingId((current) => current ?? id);
      }
      const message = fill(t.structure.renameFailed, { title, message: explain(result.error) });
      failedRenamesNow.current = withFailure(failedRenamesNow.current, { kind, id, title, message });
      setFailedRenames(failedRenamesNow.current);
    }
    await reloadOutline();
  }

  async function move(kind: Kind, ids: string[], id: string, toIndex: number) {
    const neighbors = neighborsForMove(ids, id, toIndex);
    if (!neighbors) return;
    const from = ids.indexOf(id);
    // El orden nuevo se ve mientras responde el servidor.
    setOutline((o) =>
      kind === "chapter"
        ? { ...o, chapters: moveTo(o.chapters, from, toIndex) }
        : { ...o, chapters: o.chapters.map((c) => (c.scenes.some((s) => s.id === id) ? { ...c, scenes: moveTo(c.scenes, from, toIndex) } : c)) },
    );
    const result = await (kind === "chapter" ? manuscriptApi.moveChapter(id, neighbors) : manuscriptApi.moveScene(id, neighbors));
    if (!result.ok) failed(result.error);
    await reloadOutline();
  }

  function confirmDelete() {
    const target = confirm;
    setConfirm(null); // el diálogo se cierra ya: un segundo clic no vuelve a borrar
    if (!target || deleting.current.has(target.id)) return;
    deleting.current.add(target.id);
    // Desde ya y hasta saber qué pasó no se escribe en lo que se borra: ese texto no llegaría a la papelera.
    const ids = scenesOf(target);
    setLocked((all) => new Set([...all, ...ids]));
    inOrder(() =>
      remove(target).finally(() => {
        deleting.current.delete(target.id);
        setLocked((all) => new Set([...all].filter((id) => !ids.includes(id))));
      }),
    );
  }

  async function remove(target: Target) {
    const registry = getRegistry(userId);
    const affected = scenesOf(target);
    // Antes de borrar se guarda lo pendiente: la papelera debe devolver el texto completo.
    for (const sceneId of affected) {
      const pending = registry.get(sceneId);
      if (!pending?.getState().dirty) continue;
      await pending.flush();
      if (pending.getState().dirty) return setNotice(t.remove.unsaved);
    }
    const result = await (target.kind === "chapter" ? manuscriptApi.deleteChapter(target.id) : manuscriptApi.deleteScene(target.id));
    if (!result.ok) {
      failed(result.error);
      return reloadOutline();
    }
    forgetRename(target.id);
    // Se decide antes de quitar la fila y la hoja: después el foco ya habría caído en `body`.
    const takeFocus = focusIsFree(rowElement("data-row", target.id));
    const open = openIdNow.current; // puede no ser la de cuando se pidió
    const reopen = open && affected.includes(open) ? open : null;
    const next = reopen ? neighborAfterDelete(outline, affected, reopen) : null;
    setOutline((o) => ({
      ...o,
      chapters: o.chapters
        .filter((c) => target.kind !== "chapter" || c.id !== target.id)
        .map((c) => ({ ...c, scenes: c.scenes.filter((s) => !affected.includes(s.id)) })),
    }));
    if (reopen) select(next, "replace");
    // Su autoguardado se descarta: la hoja cargada de una escena borrada no se puede reutilizar.
    setLoaded((l) => (l && affected.includes(l.sceneId) ? null : l));
    await Promise.all(affected.map((sceneId) => registry.discard(sceneId)));
    forgetTexts(affected);
    setUndo({ ...target, reopen, takeFocus });
    await reloadOutline();
  }

  async function restoreDeleted(asked: Asked) {
    const target = undo;
    if (!target) return;
    setUndo(null);
    const result = await (target.kind === "chapter" ? manuscriptApi.restoreChapter(target.id) : manuscriptApi.restoreScene(target.id));
    if (!result.ok && result.error.code === "chapter_deleted") {
      setNotice(explain(result.error));
      // La papelera toma el foco al abrirse: solo si la persona no se fue a otra cosa.
      if (stayedPut(asked) && focusIsFree()) {
        setView("trash");
        showOverlay(true);
      }
      return;
    }
    if (!result.ok) {
      changeFailures.current++;
      return setNotice(explain(result.error));
    }
    await reloadOutline();
    // Sin la escena borrada a la vista, la hoja muestra la vecina: se compara con la que había al pedirlo.
    if (target.reopen && stayedPut(asked)) select(target.reopen);
  }

  // --- Problemas al guardar --------------------------------------------------------------
  async function restoreGone(scene: SceneSaver, chapterId: string) {
    let result = await manuscriptApi.restoreScene(scene.sceneId);
    if (!result.ok && result.error.code === "chapter_deleted" && chapterId) {
      const chapter = await manuscriptApi.restoreChapter(chapterId);
      if (!chapter.ok) {
        changeFailures.current++;
        return setNotice(explain(chapter.error));
      }
      result = chapter.data.sceneIds.includes(scene.sceneId)
        ? { ok: true, data: { id: scene.sceneId, chapterId } }
        : await manuscriptApi.restoreScene(scene.sceneId);
    }
    if (!result.ok) {
      changeFailures.current++;
      return setNotice(explain(result.error));
    }
    await reloadOutline();
    await scene.retry();
  }

  async function saveMineAsNew() {
    if (!ready) return setResolving(false);
    const { sceneId, saver: original } = ready;
    const mine = original.content();
    const chapter = outline.chapters.find((c) => c.scenes.some((s) => s.id === sceneId));
    const chapterId = chapter?.id ?? ready.chapterId;
    if (!mine) return setResolving(false);
    const index = chapter?.scenes.findIndex((s) => s.id === sceneId) ?? -1;
    const progress = original.copyProgress();
    setResolving(true);
    let result;
    try {
      result = await saveAsNewScene(
        manuscriptApi,
        {
          chapterId,
          title: fill(t.conflict.copyTitle, { title: sceneTitle(sceneId) }).slice(0, 200),
          content: mine,
          originalId: sceneId,
          nextId: chapter?.scenes.slice(index + 1).find((s) => s.id !== progress.sceneId)?.id ?? null,
        },
        progress,
        original.saveCopyProgress,
      );
    } finally {
      setResolving(false); // también si lanza: los botones del conflicto no se quedan bloqueados
    }
    if (!result.ok) {
      changeFailures.current++;
      return setNotice(explain(result.error));
    }
    await getRegistry(userId).discard(sceneId); // el texto ya está a salvo en la escena nueva
    forgetTexts([sceneId]); // la original vuelve a mostrar el texto del servidor
    setLoaded((l) => (l?.sceneId === sceneId ? null : l));
    await reloadOutline();
    if (openIdNow.current === sceneId) select(result.sceneId); // si ya está en otra escena, no se la saca de ella
    setNotice(result.moved ? t.conflict.copyDone : t.conflict.copyNotMoved);
  }

  async function keepMine() {
    if (!ready || !save.conflict) return;
    setResolving(true);
    setNotice(null);
    const prepared = await prepareOverwrite(manuscriptApi, ready.sceneId, save.conflict.version);
    if (prepared.ok) await ready.saver.overwrite(prepared.version);
    else if ("changed" in prepared) {
      ready.saver.refreshConflict(prepared.changed);
      setNotice(t.conflict.changedAgain);
    } else setNotice(explain(prepared.error));
    setResolving(false);
  }

  // --- Exportar --------------------------------------------------------------------------
  /** Guarda lo pendiente de esta pestaña antes de exportar. false: algo quedó sin guardar. */
  async function savePending() {
    // Cuenta lo hecho hasta ahora: se puede cerrar el diálogo y seguir escribiendo mientras esto termina.
    const failures = changeFailures.current;
    const ids = new Set(flatScenes(outline).map((s) => s.id));
    const registry = currentRegistry();
    const written = (registry?.all() ?? [])
      .filter((s) => ids.has(s.sceneId))
      .map((saver) => ({ saver, save: saver.upToNow() }));
    await changes.current; // los cambios de estructura en camino
    const structureSaved = failedRenamesNow.current.size === 0 && changeFailures.current === failures;
    // El que se descartó entretanto ya está a salvo en otro sitio, o su escena se borró.
    const saved = await Promise.all(written.map(({ saver, save }) => registry?.get(saver.sceneId) !== saver || save()));
    return structureSaved && saved.every(Boolean);
  }

  const menuButton = useCallback(() => menuBox.current?.querySelector("button") ?? null, []);
  // Lo que se escribió y el servidor quizá no tiene: de ahí salen el contador, la estructura y la información del libro.
  const live = liveCounts(currentRegistry()?.all() ?? [], ready && words?.sceneId === ready.sceneId ? words : null);
  /** Ninguna escena tiene palabras: lo exportado saldrá sin texto. */
  const emptyBook = totalWords(flatScenes(outline), live) === 0;

  function openBookInfo() {
    // La hoja cuenta con una pausa: para no perder lo último, se toma de su autoguardado.
    const content = saver?.getState().dirty ? saver.content() : null;
    if (content && ready) setWords({ sceneId: ready.sceneId, count: countWords(docToText(content)) });
    setBookInfo(true);
  }

  function closeBookInfo() {
    setBookInfo(false);
    // Cuando el diálogo ya no esté: mientras es modal, lo demás no puede tomar el foco.
    requestAnimationFrame(() => menuButton()?.focus());
  }

  // --- Vista -----------------------------------------------------------------------------
  const figure = counterFigure(shownOutline.chapters, live, openId, wordScope);
  const sceneIds = flatScenes(outline).map((s) => s.id);
  const welcome = welcomeAction(outline.chapters);
  const openInOutline = openId !== null && sceneIds.includes(openId);
  function leaveSheet(direction: "previous" | "next") {
    const at = openId ? sceneIds.indexOf(openId) : -1;
    const target = at === -1 ? undefined : sceneIds[at + (direction === "next" ? 1 : -1)];
    if (!target || locked.has(target)) return false;
    enter(target, direction === "next" ? "start" : "end");
    return true;
  }
  const iconButton = "inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-sheet active:bg-divider";
  // Sin caja en reposo, como los botones de al lado; la flecha dice que despliega. La lista abierta lleva sus colores.
  const selectClasses =
    "h-9 max-w-full cursor-pointer rounded-control bg-transparent px-1 text-sm text-text-muted hover:bg-sheet hover:text-text active:bg-divider [&>option]:bg-sheet [&>option]:text-text";
  const demoExpired = save.status === "unauthenticated" && save.error?.code === "demo_expired";
  /** El ingreso, recordando este libro y la escena abierta. */
  const loginHref = loginPath(lang, `/${lang}/projects/${projectId}${openId ? `?scene=${openId}` : ""}`);
  const problem =
    save.status === "offline" && save.dirty ? t.problem.offline
    : save.status === "error" && save.error ? fill(t.problem.error, { message: explain(save.error) })
    : save.status === "unauthenticated" ? (demoExpired ? t.problem.demoExpired : t.problem.unauthenticated)
    : save.status === "gone" ? t.problem.gone
    : save.status === "rejected" ? t.problem.tooLarge
    : null;

  const missing =
    ready && mentions?.sceneId === ready.sceneId ? mentions.ids.filter((id) => mentionStore.lookup(id, "").missing).length : 0;
  // `mentionState` cambia con la lista: así la cuenta se rehace.
  const missingText =
    mentionState.status === "loading" || missing === 0 ? null
    : missing === 1 ? t.mentions.missingOne
    : fill(t.mentions.missingOther, { n: missing });

  const sheet = current && (
    <div className="flex flex-col gap-4">
      {current.kind === "waiting" && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert" className="rounded-control border border-error bg-error-surface p-3 text-base">
            {t.sheet.waitingCopies}
          </p>
          <button type="button" onClick={() => setReloadCount((n) => n + 1)} className="min-h-10 rounded-control border border-border bg-sheet px-4">
            {t.retry}
          </button>
          <DocPreview blocks={current.content.content ?? []} />
        </div>
      )}

      {current.kind === "missing" && <p className="text-base">{t.sheet.missing}</p>}

      {current.kind === "error" && (
        <div className="flex flex-col items-start gap-2">
          <p className="text-base">{explain(current.error)}</p>
          <button type="button" onClick={() => setReloadCount((n) => n + 1)} className="min-h-10 rounded-control border border-border bg-sheet px-4">
            {t.retry}
          </button>
        </div>
      )}
      {ready && (
        <>
          {save.conflict && ready.saver.content() && (
            <div data-conflict className="scroll-mt-4">
              <ConflictPanel
                mine={ready.saver.content()!}
                server={save.conflict.content}
                dict={t}
                busy={resolving}
                onSaveAsNew={() => {
                  setResolving(true); // ya: puede tener que esperar su turno
                  inOrder(saveMineAsNew);
                }}
                onKeepMine={() => void keepMine()}
              />
            </div>
          )}
          {ready.readOnly && !save.conflict ? (
            <>
              <p className="rounded-control border border-border bg-sheet p-3 text-base">{t.sheet.readOnly}</p>
              <DocPreview blocks={ready.content.content ?? []} />
            </>
          ) : (
            // Con un conflicto abierto la hoja queda en solo lectura hasta que se resuelva.
            !ready.readOnly && (
              <Sheet
                key={ready.key}
                content={ready.content}
                saver={ready.saver}
                editable={!save.conflict && !locked.has(ready.sceneId)}
                label={fill(t.sheet.label, { title: sceneTitle(ready.sceneId) })}
                toolbar={toolbar}
                takeEntry={takeEntry}
                // Fuera de la estructura la hoja está suelta y se volverá a montar: se espera a que esté en su sitio.
                placedSceneId={openInOutline ? ready.sceneId : null}
                onLeave={leaveSheet}
                dict={t.sheet}
                onWords={(n) => setWords({ sceneId: ready.sceneId, count: n })}
                onMentions={(ids) => setMentions({ sceneId: ready.sceneId, ids })}
                onType={() => typed.current++}
                jumpTurn={jumpTurn}
                searching={searching}
                autoDash={autoDash}
                separator={separator}
                mentionsDict={t.mentions}
                entitiesDict={dict.entities}
                errors={errors}
                onNotice={setNotice}
              />
            )
          )}
        </>
      )}
    </div>
  );

  return (
    <MentionProvider value={{ store: mentionStore, activate, unavailable: t.mentions.unavailable }}>
    <div
      data-sheet-font={font}
      data-sheet-size={fontSize}
      style={{ "--scene-separator": cssString(separator) } as CSSProperties}
      className="flex h-dvh flex-col"
    >
      <PaletteSync palette={initialPreferences.palette} />
      <header className="flex items-center border-b border-divider px-1 py-1.5 sm:gap-2 sm:px-2">
        <button
          ref={mobileToggle}
          type="button"
          onClick={toggleOverlay}
          aria-expanded={overlay}
          aria-label={overlay ? t.hideStructure : t.showStructure}
          className={`${iconButton} md:hidden`}
        >
          <SidebarSimple aria-hidden="true" size={20} />
        </button>
        <button
          type="button"
          onClick={togglePanel}
          aria-expanded={!collapsed}
          aria-label={collapsed ? t.showStructure : t.hideStructure}
          className={`${iconButton} max-md:hidden`}
        >
          <SidebarSimple aria-hidden="true" size={20} />
        </button>
        <Link href={`/${lang}/projects`} className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-control text-sm hover:bg-sheet sm:px-2">
          <ArrowLeft aria-hidden="true" size={18} />
          <span className="sr-only sm:not-sr-only">{t.projects}</span>
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-base font-semibold">{outline.project.title}</h1>
        <button
          ref={searchButton}
          type="button"
          onClick={() => (searchVisible() ? closeSearch() : openSearch())}
          aria-pressed={searching}
          aria-keyshortcuts="Control+Shift+F Meta+Shift+F"
          className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-control text-sm hover:bg-sheet aria-pressed:bg-sheet sm:px-2"
        >
          <MagnifyingGlass aria-hidden="true" size={18} />
          <span className="sr-only sm:not-sr-only">{t.search.button}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            // En estrecho la papelera puede estar elegida pero cerrada: entonces se vuelve a abrir.
            const visible = view === "trash" && (overlay || !mobileToggle.current?.offsetParent);
            setView(visible ? "structure" : "trash");
            showOverlay(!visible);
          }}
          aria-pressed={view === "trash"}
          className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-control text-sm hover:bg-sheet aria-pressed:bg-sheet max-md:hidden sm:px-2"
        >
          <Trash aria-hidden="true" size={18} />
          <span className="sr-only sm:not-sr-only">{t.trash}</span>
        </button>
        <WordCounter
          {...figure}
          lang={lang}
          dict={t}
          onToggle={() => {
            const next = figure.scope === "book" ? "chapter" : "book";
            setWordScope(next);
            void savePreference({ wordCountScope: next });
          }}
        />
        {/* Sin la sesión, el guardado recibe «no encontrado»: la escena no está borrada. */}
        {ready && <SaveStatus status={signedOut && save.status === "gone" ? "unauthenticated" : save.status} dict={t.status} />}
        <ExportControl
          ref={exporting}
          projectId={projectId}
          lang={lang}
          dict={t.export}
          errors={errors}
          languageNames={dict.nav.languageNames}
          authorName={userName}
          emptyBook={emptyBook}
          savePending={savePending}
          toastBlocked={undo !== null}
          fallbackFocus={menuButton}
          onActiveChange={setExportActive}
        />
        <button
          ref={entityToggle}
          type="button"
          onClick={toggleEntityOverlay}
          aria-expanded={entityOverlay}
          aria-label={entityOverlay ? t.entityPanel.hide : t.entityPanel.show}
          className={`${iconButton} xl:hidden`}
        >
          <IdentificationCard aria-hidden="true" size={20} />
        </button>
        <button
          type="button"
          onClick={toggleEntityPanel}
          aria-expanded={!entityCollapsed}
          aria-label={entityCollapsed ? t.entityPanel.show : t.entityPanel.hide}
          className={`${iconButton} max-xl:hidden`}
        >
          <IdentificationCard aria-hidden="true" size={20} />
        </button>
        <span ref={menuBox} className="contents">
        <Menu
          onClose={() => void saveSeparator()}
          label={exportActive ? t.export.menuBusy : t.menu}
          trigger={
            <span className="relative">
              <DotsThreeVertical aria-hidden="true" size={20} weight="bold" />
              {/* En estrecho «Exportar» está dentro del menú: el punto dice que hay una en curso. */}
              {exportActive && <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-accent md:hidden" />}
            </span>
          }
        >
          {(close) => (
            <div className="flex flex-col gap-3 p-2">
              <Link href={`/${lang}/projects/${projectId}/outline`} className={menuItemClasses}>
                <ListChecks aria-hidden="true" size={18} />
                {t.outline}
              </Link>
              <button
                type="button"
                onClick={() => {
                  close();
                  exporting.current?.open(menuButton());
                }}
                aria-haspopup="dialog"
                className={`${menuItemClasses} md:hidden`}
              >
                <Export aria-hidden="true" size={18} />
                {exportActive ? t.export.buttonBusy : t.export.button}
              </button>
              <button
                type="button"
                onClick={() => {
                  close();
                  setView("trash");
                  showOverlay(true);
                }}
                className={`${menuItemClasses} md:hidden`}
              >
                <Trash aria-hidden="true" size={18} />
                {t.trash}
              </button>
              <LanguageSwitcher current={lang} dict={dict.nav} />
              <ThemeSwitcher dict={dict.nav} />
              <PaletteSwitcher dict={dict.nav} onSelect={(palette) => void savePreference({ palette })} />
              <fieldset className="flex w-64 max-w-full min-w-0 flex-col gap-1">
                <legend className="text-sm font-medium">{t.writing.title}</legend>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={autoDash}
                    aria-describedby={dashHint}
                    onChange={() => {
                      setAutoDash(!autoDash);
                      void savePreference({ autoDash: !autoDash });
                    }}
                  />
                  {t.writing.autoDash}
                </label>
                <p id={dashHint} className="text-sm text-text-muted">{t.writing.autoDashHint}</p>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={spaceOnly}
                    aria-describedby={`${separatorId}-space`}
                    onChange={() => {
                      setSpaceOnly(!spaceOnly);
                      void savePreference({ spaceBetweenScenes: !spaceOnly });
                    }}
                  />
                  {t.writing.spaceOnly}
                </label>
                <p id={`${separatorId}-space`} className="text-sm text-text-muted">{t.writing.spaceOnlyHint}</p>
                <label htmlFor={separatorId} className="mt-2 text-sm">{t.writing.separator}</label>
                <input
                  id={separatorId}
                  type="text"
                  value={separatorDraft}
                  autoComplete="off"
                  spellCheck={false}
                  aria-describedby={`${separatorId}-hint ${separatorId}-pdf`}
                  onChange={(event) => setSeparatorDraft(clipSeparator(event.target.value))}
                  onBlur={() => void saveSeparator()}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.nativeEvent.isComposing) void saveSeparator();
                  }}
                  className="min-h-9 w-full rounded-control border border-border bg-sheet px-3 text-base hover:border-text"
                />
                <p id={`${separatorId}-hint`} className="text-sm text-text-muted">{t.writing.separatorHint}</p>
                {/* Siempre presente, para que el aviso se anuncie al aparecer; vacío no ocupa ni la separación. */}
                <p id={`${separatorId}-pdf`} role="status" className="text-sm font-medium empty:-mt-1">
                  {pdfSupports(separator) ? "" : t.writing.pdfFallback}
                </p>
              </fieldset>
              <div className="flex w-64 max-w-full min-w-0 flex-col gap-1">
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={without}
                    aria-describedby={`${separatorId}-mode`}
                    onChange={() => changeProject({ withoutScenes: !without })}
                  />
                  {t.modeSetting.label}
                </label>
                <p id={`${separatorId}-mode`} className="text-sm text-text-muted">{t.modeSetting.hint}</p>
              </div>
              {!without && (
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={hideTitles}
                    onChange={() => {
                      setHideTitles(!hideTitles);
                      void savePreference({ hideSceneTitles: !hideTitles });
                    }}
                  />
                  {t.hideSceneTitles}
                </label>
              )}
              <fieldset className="flex w-64 max-w-full min-w-0 flex-col gap-1">
                <legend className="text-sm font-medium">{dict.chapterDialogs.settings}</legend>
                <label className="flex flex-col gap-1 text-sm">
                  {dict.chapterDialogs.numberingLabel}
                  <select
                    value={numbering ?? "arabic"}
                    onChange={(event) => changeProject({ chapterNumbering: event.target.value as ChapterNumbering })}
                    className="min-h-9 w-full rounded-control border border-border bg-sheet px-2 text-sm hover:border-text"
                  >
                    {CHAPTER_NUMBERINGS.map((value) => (
                      <option key={value} value={value}>{dict.chapterDialogs.numbering[value]}</option>
                    ))}
                  </select>
                </label>
                <label className="flex min-h-9 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={outline.project.ask_chapter_description}
                    onChange={(event) => changeProject({ askChapterDescription: event.target.checked })}
                  />
                  {dict.chapterDialogs.askDescription}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    setTitleFormat(true);
                  }}
                  aria-haspopup="dialog"
                  className={menuItemClasses}
                >
                  <TextAa aria-hidden="true" size={18} />
                  {dict.chapterDialogs.titleFormat}
                </button>
              </fieldset>
              <LogoutButton lang={lang} userId={userId} isDemo={demoExpiresAt !== null} dict={dict.projects} errors={errors} />
              <button
                type="button"
                onClick={() => {
                  close();
                  openBookInfo();
                }}
                aria-haspopup="dialog"
                className={menuItemClasses}
              >
                <Info aria-hidden="true" size={18} />
                {t.bookInfo.button}
              </button>
            </div>
          )}
        </Menu>
        </span>
      </header>

      {demoExpiresAt && (
        <div className="shrink-0 border-b border-divider px-2 py-1">
          <DemoNotice lang={lang} userId={userId} expiresAt={demoExpiresAt} dict={dict.demo} />
        </div>
      )}

      <div className="relative flex min-h-0 flex-1">
        <div
          ref={panel}
          tabIndex={-1}
          // En estrecho el panel tapa el texto: si el foco sale de él, se cierra (el foco nunca queda debajo).
          onBlur={(event) => {
            const next = event.relatedTarget;
            // Los botones que abren y cierran el panel deciden ellos.
            if (next && !event.currentTarget.contains(next) && next !== mobileToggle.current && next !== searchButton.current) setOverlay(false);
          }}
          className={`${overlay ? "flex" : "hidden"} ${collapsed && view === "structure" ? "md:hidden" : "md:flex"} absolute inset-y-0 left-0 z-20 w-(--panel-width) max-w-[85vw] flex-col overflow-y-auto border-r border-divider bg-surface md:static md:z-auto md:max-w-none md:shrink-0`}
        >
          {view === "search" ? (
            <SearchPanel search={search} dict={t} errors={errors} inputRef={searchInput} onBack={backFromSearch} onOpen={openResult} />
          ) : view === "trash" ? (
            <TrashPanel
              projectId={projectId}
              lang={lang}
              dict={t}
              errors={errors}
              onBack={() => setView("structure")}
              chapterNames={chapterNames}
              withoutScenes={without}
              queueRestore={queueRestore}
              onRestored={() => {
                void reloadOutline();
                // Solo si la abierta era la que faltaba: recargar una hoja en uso movería el cursor.
                if (current?.kind === "missing") setReloadCount((n) => n + 1);
              }}
            />
          ) : (
            <Structure
              outline={shownOutline}
              openId={openId}
              editingId={editingId}
              liveWords={live}
              view={panelView}
              onViewChange={changePanelView}
              dict={t}
              onSelect={(sceneId) => {
                if (sceneId !== openId && !locked.has(sceneId)) select(sceneId);
                if (overlay) {
                  setOverlay(false);
                  document.getElementById("main")?.focus();
                }
              }}
              // Con otro título en camino, el campo se abre con ese y no con el que falló antes.
              draftTitles={new Map([...failedRenames].filter(([id]) => !pendingTitles.has(id)))}
              onEdit={(id) => {
                cancelSheetFocus(); // va a escribir un título: la hoja que venga de camino no le quita el foco
                setEditingId(id);
              }}
              onCancelRename={forgetRename}
              onRename={(kind, id, title) => {
                const turn = showTitle(kind, id, title);
                inOrder(() => rename(kind, id, title, turn));
              }}
              onCreateChapter={requestChapter}
              onShowChapter={(id) => {
                // Donde el panel tapa el texto, se cierra, como al elegir una escena. Antes de escribir: el foco acaba en la hoja.
                if (overlay) {
                  setOverlay(false);
                  document.getElementById("main")?.focus();
                }
                if (without) writeInChapter(id);
                else document.querySelector(`[data-flow-chapter="${id}"]`)?.scrollIntoView({ block: "start" });
              }}
              onEditTitle={(id) => setChapterDialog({ kind: "title", id })}
              onEditDescription={(id) => setChapterDialog({ kind: "description", id })}
              onRemoveDescription={(id) => setChapterDialog({ kind: "removeDescription", id })}
              onCreateScene={(chapterId) => {
                const asked = askedNow();
                create(() => createScene(chapterId, asked));
              }}
              onMove={(kind, ids, id, toIndex) => inOrder(() => move(kind, ids, id, toIndex))}
              onDelete={(kind, id) => setConfirm({ kind, id })}
            />
          )}
        </div>

        <main id="main" tabIndex={-1} className="flex min-w-0 flex-1 flex-col outline-none">
          {/* Fuera del texto, que puede ser muy largo: los avisos y el formato siguen a la vista al desplazarse. */}
          <div className="flex max-h-[45dvh] shrink-0 flex-col overflow-y-auto border-b border-divider px-2 py-1">
            <div role="status" className="flex flex-col gap-2 not-empty:pb-2">
              {notice && (
                <div className="flex items-start gap-2 rounded-control border border-border bg-sheet p-3 text-base">
                  <p className="min-w-0 flex-1">{notice}</p>
                  <button type="button" onClick={() => setNotice(null)} aria-label={t.dismiss} className={iconButton}>
                    <X aria-hidden="true" size={16} />
                  </button>
                </div>
              )}
              {[...failedRenames.values()].map((failure) => (
                <div key={failure.id} className="flex flex-wrap items-start gap-2 rounded-control border border-error bg-error-surface p-3 text-base">
                  <p className="min-w-0 flex-1">{failure.message}</p>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId((current) => (current === failure.id ? null : current));
                      // Si el campo acaba de enviar otro título, va antes en la fila: aquí se lee lo que quede.
                      inOrder(async () => {
                        const latest = failedRenamesNow.current.get(failure.id);
                        // Si hay uno más nuevo en camino, reintentar el viejo lo pisaría.
                        if (!latest || pendingTitlesNow.current.has(latest.id)) return;
                        await rename(latest.kind, latest.id, latest.title, showTitle(latest.kind, latest.id, latest.title));
                      });
                    }}
                    className="min-h-9 rounded-control border border-border bg-sheet px-3"
                  >
                    {t.retry}
                  </button>
                  <button type="button" onClick={() => forgetRename(failure.id)} aria-label={t.dismiss} className={iconButton}>
                    <X aria-hidden="true" size={16} />
                  </button>
                </div>
              ))}
              {signedOut && (
                <div className="flex flex-col items-start gap-2 rounded-control border border-error bg-error-surface p-3 text-base">
                  {/* A una demo no se vuelve a entrar. */}
                  {demoExpiresAt ? (
                    <p>{t.problem.signedOutDemo}</p>
                  ) : (
                    <>
                      <p>{t.problem.signedOut}</p>
                      <a href={`/${lang}/login`} target="_blank" rel="noopener" className="font-medium text-accent underline underline-offset-4">
                        {t.problem.loginNewTab}
                      </a>
                    </>
                  )}
                </div>
              )}
            </div>
            {ready && problem && !signedOut && (
              <div className="mb-2 flex flex-col items-start gap-2 rounded-control border border-error bg-error-surface p-3 text-base">
                <p>{problem}</p>
                {save.status === "error" && (
                  <button type="button" onClick={() => void ready.saver.retry()} className="min-h-10 rounded-control border border-border bg-sheet px-4">
                    {t.retry}
                  </button>
                )}
                {save.status === "gone" && (
                  <button type="button" onClick={() => inOrder(() => restoreGone(ready.saver, ready.chapterId))} className="min-h-10 rounded-control border border-border bg-sheet px-4">
                    {t.problem.restoreScene}
                  </button>
                )}
                {save.status === "unauthenticated" && (
                  <a
                    href={loginHref}
                    onClick={(event) => {
                      event.preventDefault();
                      void leaveKeepingDrafts(loginHref);
                    }}
                    className="min-h-10 py-2 font-medium text-accent underline underline-offset-4"
                  >
                    {demoExpired ? t.problem.demoExpiredAction : t.problem.login}
                  </a>
                )}
              </div>
            )}
            <div className="mx-auto flex min-h-9 w-full max-w-[calc(var(--sheet-measure)*1.25)] flex-wrap items-center gap-1 py-0.5">
              {/* Aquí pone la hoja sus botones. */}
              <div ref={setToolbar} className="contents" />
              <select
                aria-label={t.fontLabel}
                title={t.fontLabel}
                value={font}
                onChange={(event) => {
                  const value = event.target.value as Preferences["sheetFont"];
                  setFont(value);
                  void savePreference({ sheetFont: value });
                }}
                className={selectClasses}
              >
                {(["serif", "literata", "geist", "sans"] as const).map((value) => (
                  <option key={value} value={value}>{t.fonts[value]}</option>
                ))}
              </select>
              <select
                aria-label={t.sizeLabel}
                title={t.sizeLabel}
                value={fontSize}
                onChange={(event) => {
                  const value = event.target.value as Preferences["sheetFontSize"];
                  setFontSize(value);
                  void savePreference({ sheetFontSize: value });
                }}
                className={selectClasses}
              >
                {(["small", "normal", "large", "xlarge"] as const).map((value) => (
                  <option key={value} value={value}>{t.sizes[value]}</option>
                ))}
              </select>
            </div>
            <p role="status" className="mx-auto w-full max-w-[calc(var(--sheet-measure)*1.25)] text-sm text-text-muted">
              {missingText}
            </p>
          </div>
          <div
            ref={scroller}
            data-flow-scroll
            {...edgeTracking}
            className="group/edges min-h-0 flex-1 overflow-y-auto bg-desk px-2 py-3 sm:px-4 sm:py-6"
          >
            {/* Un botón por ancho, como en la barra: donde el panel es fijo guarda la preferencia; donde tapa, no. */}
            {!overlay && <PanelEdgeButton side="left" label={t.showStructure} onClick={toggleOverlay} className="md:hidden" />}
            {collapsed && view === "structure" && (
              <PanelEdgeButton side="left" label={t.showStructure} onClick={openPanelFromEdge} className="max-md:hidden" />
            )}
            {/* El espacio libre del final va una sola vez, al acabar el libro. */}
            <div className="mx-auto flex min-h-full w-full max-w-[calc(var(--sheet-measure)*1.25)] flex-col gap-6 pb-[40dvh]">
              {welcome && (
                <WelcomeBox
                  dict={t.welcome}
                  withoutScenes={without}
                  hasChapters={welcome.kind === "scene"}
                  busy={starting}
                  error={startError}
                  onStart={requestStart}
                />
              )}
              {!welcome && !openId && <p className={`${paperClasses} text-base text-text-muted`}>{t.sheet.pickScene}</p>}
              {/* La abierta no está en la estructura (se borró en otro lugar, o la dirección es de otro libro). */}
              {openId && !openInOutline && <div className={paperClasses}>{sheet ?? <SceneSkeleton label={t.sheet.loading} />}</div>}
              <SceneFlow outline={shownOutline} openId={openId} texts={texts} hideTitles={hideTitles} spaceOnly={spaceOnly} liveWords={live} parts={parts} onStartChapter={writeInChapter} dict={t} explain={explain} onText={rememberText} onEnter={enter}>
                {sheet}
              </SceneFlow>
            </div>
            {!entityOverlay && <PanelEdgeButton side="right" label={t.entityPanel.show} onClick={toggleEntityOverlay} className="xl:hidden" />}
            {entityCollapsed && (
              <PanelEdgeButton side="right" label={t.entityPanel.show} onClick={openEntityPanelFromEdge} className="max-xl:hidden" />
            )}
          </div>
        </main>

        <div
          ref={entityPanel}
          role="complementary"
          aria-label={t.entityPanel.title}
          tabIndex={-1}
          // Como el de la estructura: superpuesto, se cierra si el foco sale de él.
          onBlur={(event) => {
            const next = event.relatedTarget;
            if (next && !event.currentTarget.contains(next) && next !== entityToggle.current) setEntityOverlay(false);
          }}
          className={`${entityOverlay ? "flex" : "hidden"} ${entityCollapsed ? "xl:hidden" : "xl:flex"} absolute inset-y-0 right-0 z-20 w-(--entity-panel-width) max-w-[85vw] flex-col overflow-y-auto border-l border-divider bg-surface xl:static xl:z-auto xl:max-w-none xl:shrink-0`}
        >
          <EntityPanel
            lang={lang}
            projectId={projectId}
            newTab={dict.newTab}
            activation={entity.activation}
            turn={entity.turn}
            dict={t}
            errors={errors}
            withoutScenes={without}
            onClose={closeEntityOverlay}
            entitiesDict={dict.entities}
            onOpenScene={openScene}
            onHighlight={(id) => changeHighlight(() => mentionStore.toggleHighlight(id))}
            onHighlightAll={() => changeHighlight(mentionStore.toggleHighlightAll)}
          />
        </div>
      </div>

      {bookInfo && (
        <BookInfoDialog
          projectId={projectId}
          lang={lang}
          dict={t}
          chapters={shownOutline.chapters}
          numbering={numbering}
          withoutScenes={without}
          createdAt={outline.project.created_at}
          live={live}
          currentChapterId={currentChapter(shownOutline.chapters, openId)?.id ?? null}
          entities={mentionState.entities}
          groups={mentionState.groups}
          entitiesStatus={mentionState.status}
          loadingCards={t.mentions.loading}
          onReloadEntities={mentionStore.reload}
          explain={explain}
          onClose={closeBookInfo}
        />
      )}

      {titleFormat && (
        <TitleFormatDialog
          current={{
            titleFont: shownOutline.project.title_font,
            titleSize: shownOutline.project.title_size,
            titleAlign: shownOutline.project.title_align,
          }}
          dict={dict.chapterDialogs}
          names={t}
          onSave={saveTitleFormat}
          onCancel={closeTitleFormat}
        />
      )}

      {setup && (
        <ChapterSetupDialog
          askNumbering={setup.askNumbering}
          askDescription={setup.askDescription}
          dict={dict.chapterDialogs}
          onDone={(chosen) => {
            setSetup(null);
            // Se ve ya, para que otro «Nuevo capítulo» antes de la recarga no vuelva a preguntar.
            const patch = setupPatch(chosen);
            if (patch) showProjectPatch(patch);
            if (setup.welcome) queueStart(setup.asked, setup.welcome.without, chosen);
            else create(() => createChapter(setup.asked, chosen));
          }}
        />
      )}

      {dialogChapter && chapterDialog?.kind === "title" && (
        <ChapterTitleDialog
          chapter={dialogChapter}
          dict={dict.chapterDialogs}
          onSave={(changes) => saveTitle(dialogChapter.id, changes)}
          onCancel={() => setChapterDialog(null)}
        />
      )}

      {dialogChapter && chapterDialog?.kind === "description" && (
        <ChapterDescriptionDialog
          name={targetTitle({ kind: "chapter", id: dialogChapter.id })}
          description={dialogChapter.description}
          dict={dict.chapterDialogs}
          onSave={(description) => saveDescription(dialogChapter.id, description)}
          onCancel={() => setChapterDialog(null)}
        />
      )}

      <ConfirmDialog
        open={!!dialogChapter && chapterDialog?.kind === "removeDescription"}
        title={dialogChapter ? fill(dict.chapterDialogs.removeTitle, { title: targetTitle({ kind: "chapter", id: dialogChapter.id }) }) : ""}
        confirmLabel={dict.chapterDialogs.removeConfirm}
        cancelLabel={t.cancel}
        onCancel={() => setChapterDialog(null)}
        onConfirm={() => dialogChapter && saveDescription(dialogChapter.id, "")}
      >
        <p>{dict.chapterDialogs.removeBody}</p>
      </ConfirmDialog>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? fill(confirm.kind === "chapter" ? t.remove.chapterTitle : t.remove.sceneTitle, { title: targetTitle(confirm) }) : ""}
        confirmLabel={confirm?.kind === "chapter" ? t.remove.confirmChapter : t.remove.confirmScene}
        cancelLabel={t.cancel}
        onCancel={() => setConfirm(null)}
        onConfirm={confirmDelete}
      >
        <p>{confirm?.kind === "chapter" ? fill(t.remove.chapterBody, { n: scenesOf(confirm).length }) : t.remove.sceneBody}</p>
      </ConfirmDialog>

      {/* Siempre presente, para que el lector de pantalla anuncie el aviso aunque no tome el foco. */}
      <p role="status" className="sr-only">
        {undo && <span key={undo.id}>{undo.kind === "chapter" ? t.remove.chapterDone : t.remove.sceneDone}</span>}
      </p>

      {undo && (
        <Toast
          key={undo.id}
          takeFocus={undo.takeFocus}
          message={undo.kind === "chapter" ? t.remove.chapterDone : t.remove.sceneDone}
          actionLabel={t.remove.undo}
          dismissLabel={t.dismiss}
          onAction={() => {
            const asked = askedNow();
            inOrder(() => restoreDeleted(asked));
          }}
          onDismiss={() => setUndo(null)}
        />
      )}
    </div>
    </MentionProvider>
  );
}
