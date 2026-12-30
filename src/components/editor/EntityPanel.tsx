"use client";

// El panel de fichas del editor: «Resaltar todas», una sección plegable por grupo y la ficha desplegada (ADR 0016).
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { CaretDown, CaretRight, Highlighter, X } from "@phosphor-icons/react/ssr";
import { translateEntityError } from "@/i18n/entity-errors";
import { entitySections } from "@/lib/editor/entity-sections";
import { visibleFields } from "@/lib/editor/entity-fields";
import { isHighlighted } from "@/lib/editor/mention-highlight";
import { entitiesApi } from "@/lib/entities/client";
import { groupName, templateOf, typeOf } from "@/lib/entities/groups";
import { fill } from "@/i18n/format";
import { CardBody,EntityCard, focusPanel, keepFocusInPanel, keepFocusNearby, LoadingLines, type CardDetail, type DetailProps } from "./EntityCard";
import { useMentions, useMentionState } from "./mentions";

/** Una mención pulsada; `n` cambia con cada pulsación, también en la misma. */
export type Activation = { id: string; n: number };

/** Al entrar al editor: el primer grupo a la vista y los demás plegados. No se recuerda entre visitas. */
const OPEN_AT_START: Readonly<Record<string, boolean>> = {};

type Props = Pick<DetailProps, "lang" | "projectId" | "newTab" | "dict" | "errors" | "entitiesDict" | "onOpenScene" | "withoutScenes"> & {
  activation: Activation | null;
  /** Cambia cada vez que la ficha se vuelve a mostrar: se pide de nuevo. */
  turn: number;
  /** Solo donde el panel tapa el texto. */
  onClose: () => void;
  onHighlight: (entityId: string) => void;
  onHighlightAll: () => void;
};

export function EntityPanel({ activation, turn, onClose, onHighlight, onHighlightAll, ...shared }: Props) {
  const { lang, projectId, newTab, dict, errors, entitiesDict } = shared;
  const t = dict.entityPanel;
  const { store } = useMentions();
  const { status, entities, groups, highlight } = useMentionState(store);
  const [open, setOpen] = useState(OPEN_AT_START);
  /** La única ficha desplegada, en minúsculas. */
  const [expanded, setExpanded] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<CardDetail | null>(null);
  const [again, setAgain] = useState(0);
  const [seen, setSeen] = useState(0);
  /** Falta abrir la sección de la mención pulsada: su grupo no se sabe hasta tener la lista. */
  const [reveal, setReveal] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  /** La última pulsación cuya ficha ya se llevó a la vista. */
  const scrolled = useRef(0);
  const sectionId = useId();

  const row = status === "ready" ? entities.find((e) => e.id.toLowerCase() === expanded) : undefined;
  if (activation && activation.n !== seen) {
    setSeen(activation.n);
    setExpanded(activation.id.toLowerCase());
    setReveal(true);
  } else if (reveal && row) {
    setReveal(false);
    setOpen((o) => ({ ...o, [row.group_id]: true }));
  }

  // Next conserva oculta la página al salir: al volver las secciones están como al entrar.
  useLayoutEffect(
    () => () => {
      setOpen(OPEN_AT_START);
      setExpanded(null);
      setLoaded(null);
      setReveal(false);
    },
    [],
  );

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setAgain((n) => n + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!expanded) return;
    let late = false; // ya se pidió otra: esta respuesta se descarta

    async function load(id: string) {
      // Si la ficha ya se veía, un fallo al volver a pedirla la deja como estaba: sin parpadeo y con sus apariciones.
      const fail = (error: Extract<CardDetail, { phase: "error" }>["error"]) =>
        setLoaded((l) => (l?.id === id && l.phase === "ready" ? l : { id, phase: "error", error }));
      const result = await entitiesApi.get(id);
      if (late) return;
      if (!result.ok) {
        if (result.error.status !== 404) return fail(result.error);
        store.forget(id);
        return setLoaded({ id, phase: "gone" });
      }
      const entity = result.data;
      const listed = () => store.getState().entities.some((e) => e.id === entity.id);
      // Si no está en la lista del libro, puede que la lista esté vieja: se pide antes de decidir.
      const fresh = listed() || (await store.reload());
      if (late) return;
      // Con una lista vieja y la recarga fallida no se sabe si está en el libro: es un error, no un «no está».
      if (!fresh && store.getState().status === "ready" && !listed()) {
        return fail(store.lastError() ?? { status: 0, code: "network" });
      }
      if (store.getState().status === "ready" && !listed()) return setLoaded({ id, phase: "elsewhere" });
      store.remember(entity);
      // Los grupos se piden de nuevo: sus campos pudieron cambiar en otra pestaña.
      const found = await entitiesApi.listGroups(projectId);
      if (late) return;
      if (!found.ok) return fail(found.error);
      const group = found.data.groups.find((g) => g.id === entity.group_id);
      if (!group) return fail({ status: 0, code: "unknown" });
      setLoaded({ id, phase: "ready", entity, fields: visibleFields(entity, templateOf(group, entity.type_id), entitiesDict) });
    }
    void load(expanded);
    return () => {
      late = true;
    };
  }, [expanded, turn, again, store, projectId, entitiesDict]);

  // Lo cargado de otra ficha no se muestra.
  const detail = loaded && loaded.id === expanded ? loaded : null;

  // La ficha de una mención pulsada se lleva a la vista, y otra vez cuando llegan sus datos y crece.
  useEffect(() => {
    if (!activation || scrolled.current === activation.n || expanded !== activation.id.toLowerCase()) return;
    const card =
      root.current?.querySelector(`[data-card="${CSS.escape(expanded)}"]`) ?? root.current?.querySelector("[data-detail]");
    if (!card) return;
    card.scrollIntoView({ block: detail ? "start" : "nearest" });
    if (detail) scrolled.current = activation.n;
  });

  function toggleCard(id: string) {
    setExpanded(expanded === id ? null : id);
    setLoaded(null);
    setReveal(false);
  }

  /** El aviso de una ficha no disponible. El panel se queda con el foco antes de que el botón desaparezca. */
  function closeNotice(from: Element) {
    focusPanel(from);
    setExpanded(null);
    setLoaded(null);
    setReveal(false);
  }

  function retry(from: Element) {
    // «Reintentar» desaparece al pulsarlo: el foco pasa a la ficha, o al panel si no tiene fila.
    const toggle = from.closest("[data-card]")?.querySelector<HTMLElement>("[data-card-toggle]");
    if (toggle) toggle.focus();
    else focusPanel(from);
    setLoaded(null);
    setAgain((n) => n + 1);
  }

  const body = <CardBody {...shared} detail={detail} onRetry={retry} />;
  const sections = entitySections(entities, groups, lang);

  return (
    <div ref={root} className="flex flex-col gap-3 p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-text-muted">{t.title}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-sheet active:bg-divider xl:hidden"
        >
          <X aria-hidden="true" size={16} />
        </button>
      </div>

      <button
        type="button"
        onClick={onHighlightAll}
        aria-pressed={highlight.all}
        className="flex min-h-10 items-center gap-1.5 self-start rounded-control border border-border bg-sheet px-4 text-sm aria-pressed:bg-divider aria-pressed:font-semibold"
      >
        <Highlighter aria-hidden="true" size={18} weight={highlight.all ? "fill" : "regular"} />
        {t.highlightAll}
      </button>

      {/* La desplegada sin fila: la de una mención borrada o de otro libro, o con la lista todavía sin cargar. */}
      {expanded && !row && (
        <div ref={keepFocusInPanel} data-detail className="flex flex-col gap-2">
          {detail?.phase === "gone" || detail?.phase === "elsewhere" ? (
            <div className="flex items-start gap-1">
              <div role="status" className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
                <p className="font-medium">{detail.phase === "gone" ? t.gone : t.elsewhere}</p>
                <p className="text-text-muted">{t.keptName}</p>
              </div>
              <button
                type="button"
                onClick={(event) => closeNotice(event.currentTarget)}
                aria-label={t.closeNotice}
                title={t.closeNotice}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-sheet active:bg-divider"
              >
                <X aria-hidden="true" size={16} />
              </button>
            </div>
          ) : (
            <>
              {detail?.phase === "ready" && <h3 className="text-lg font-semibold break-words">{detail.entity.name}</h3>}
              {body}
            </>
          )}
        </div>
      )}

      {status === "loading" && <LoadingLines label={t.listLoading} />}

      {status === "error" && (
        <div ref={keepFocusInPanel} className="flex flex-col items-start gap-2 text-sm">
          <p role="alert">{translateEntityError(errors, store.lastError() ?? { status: 0, code: "network" })}</p>
          <button
            type="button"
            onClick={(event) => {
              focusPanel(event.currentTarget); // el botón desaparece cuando llega la lista
              void store.reload();
            }}
            className="min-h-10 rounded-control border border-border bg-sheet px-4"
          >
            {dict.retry}
          </button>
        </div>
      )}

      {status === "ready" &&
        sections.map(({ group, entities: cards }, index) => {
          const title = groupName(group, entitiesDict);
          const shown = open[group.id] ?? index === 0;
          const id = `${sectionId}-${group.id}`;
          return (
            <div key={group.id} data-focus-home className="flex flex-col gap-1">
              <h3>
                <button
                  type="button"
                  data-focus-target
                  onClick={() => setOpen((o) => ({ ...o, [group.id]: !shown }))}
                  aria-expanded={shown}
                  aria-controls={id}
                  className="flex min-h-10 w-full items-center gap-1.5 rounded-control px-1 text-left font-semibold hover:bg-sheet active:bg-divider"
                >
                  {shown ? <CaretDown aria-hidden="true" size={16} /> : <CaretRight aria-hidden="true" size={16} />}
                  <span className="min-w-0 break-words">{title}</span>
                  <span className="ml-auto text-sm font-normal text-text-muted">{cards.length}</span>
                </button>
              </h3>
              <div id={id} hidden={!shown}>
                {cards.length === 0 ? (
                  <div ref={keepFocusNearby} className="flex flex-col items-start gap-1 px-1 text-sm">
                    <p className="break-words text-text-muted">{fill(t.empty, { group: title })}</p>
                    <a
                      href={`/${lang}/projects/${projectId}/entities/new?group=${group.id}`}
                      target="_blank"
                      rel="noopener"
                      className="inline-flex min-h-9 items-center rounded-control font-medium text-accent underline underline-offset-4"
                    >
                      {fill(t.createIn, { group: title })}
                      <span className="sr-only"> {newTab}</span>
                    </a>
                  </div>
                ) : (
                  <ul className="flex flex-col">
                    {cards.map((entity) => {
                      const key = entity.id.toLowerCase();
                      return (
                        <EntityCard
                          key={key}
                          entity={entity}
                          type={typeOf(group, entity.type_id)?.name}
                          expanded={expanded === key}
                          highlighted={isHighlighted(highlight, key)}
                          dict={dict}
                          onToggle={() => toggleCard(key)}
                          onHighlight={() => onHighlight(entity.id)}
                        >
                          {body}
                        </EntityCard>
                      );
                    })}
                  </ul>
                )}
              </div>
            </div>
          );
        })}

      {!expanded && <p className="text-sm text-text-muted">{t.hint}</p>}
    </div>
  );
}
