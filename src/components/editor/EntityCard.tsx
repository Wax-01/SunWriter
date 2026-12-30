"use client";

// Una ficha en el panel: su fila (nombre y resaltado) y lo que se ve al desplegarla (ADR 0016).
import { useId, useRef, type ReactNode } from "react";
import { ArrowSquareOut, CaretDown, CaretRight, Highlighter } from "@phosphor-icons/react/ssr";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import type { VisibleField } from "@/lib/editor/entity-fields";
import type { Entity } from "@/lib/entities/client";
import { AppearanceList, useAppearancesStore, useAppearancesView } from "../entities/Appearances";
import { Skeleton } from "../Skeleton";
import { outsideSceneHref } from "@/lib/editor/panel-view";

export type CardDetail = { id: string } & (
  | { phase: "ready"; entity: Entity; fields: VisibleField[] }
  /** `gone`: ya no existe. `elsewhere`: existe, pero no se puede usar en este libro. */
  | { phase: "gone" | "elsewhere" }
  | { phase: "error"; error: ApiError }
);

/** El panel entero: recibe el foco cuando desaparece el botón que lo tenía. */
export const focusPanel = (from: Element | null) => from?.closest<HTMLElement>('[role="complementary"]')?.focus();

// Para lo que puede desaparecer solo (una recarga al volver a la pestaña): van como `ref`, que React suelta antes de
// quitar el elemento. Si tenía el foco, no cae en la página. Son funciones fijas: así solo se sueltan al quitarlo.
function rescueFocus(target: (element: HTMLElement) => HTMLElement | null | undefined) {
  return (element: HTMLElement | null) => () => {
    if (!element?.contains(document.activeElement)) return;
    const next = target(element);
    if (next) next.focus();
    else focusPanel(element);
  };
}
export const keepFocusInPanel = rescueFocus(() => null);
/** Al botón de la ficha o de la sección que lo contiene (`data-focus-home`); sin ninguno, al panel. */
export const keepFocusNearby = rescueFocus((element) =>
  element.closest("[data-focus-home]")?.querySelector<HTMLElement>("[data-focus-target]"),
);

export function LoadingLines({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-4/5" />
    </div>
  );
}

export type DetailProps = {
  lang: Locale;
  projectId: string;
  /** Lo que se lee tras «Editar» (abre otra pestaña). */
  newTab: string;
  /** null mientras se pide. */
  detail: CardDetail | null;
  dict: Dictionary["editor"];
  errors: Dictionary["errors"];
  entitiesDict: Dictionary["entities"];
  /** El modo del libro abierto: al cambiarlo, las apariciones ya pedidas dejan de valer. */
  withoutScenes: boolean;
  /** Abre una escena en la que aparece la ficha. */
  onOpenScene: (bookId: string, sceneId: string) => void;
  onRetry: (from: Element) => void;
};

/** La carga, el error o los datos. Los avisos de ficha no disponible van aparte, arriba del panel. */
export function CardBody({ lang, projectId, newTab, detail, dict, errors, entitiesDict, withoutScenes, onOpenScene, onRetry }: DetailProps) {
  const t = dict.entityPanel;
  if (!detail) return <LoadingLines label={t.loading} />;
  if (detail.phase === "error") {
    return (
      // Con `key`, React no aprovecha este elemento para la ficha cargada: lo quita, y el foco se conserva.
      <div key="error" ref={keepFocusNearby} className="flex flex-col items-start gap-2 text-sm">
        <p role="alert">{translateEntityError(errors, detail.error)}</p>
        <button type="button" onClick={(event) => onRetry(event.currentTarget)} className="min-h-10 rounded-control border border-border bg-sheet px-4">
          {dict.retry}
        </button>
      </div>
    );
  }
  if (detail.phase !== "ready") return null;
  return (
    <div key="ready" ref={keepFocusNearby} className="flex flex-col gap-3">
      {/* En otra pestaña: la escena sigue como estaba. Al volver, la ficha se pide de nuevo. */}
      <a
        href={`/${lang}/projects/${projectId}/entities/${detail.entity.id}`}
        target="_blank"
        rel="noopener"
        className="inline-flex min-h-9 items-center gap-1.5 self-start rounded-control font-medium text-accent underline underline-offset-4"
      >
        {t.edit}
        <ArrowSquareOut aria-hidden="true" size={16} />
        <span className="sr-only">{newTab}</span>
      </a>
      {detail.fields.length === 0 ? (
        <p className="text-sm text-text-muted">{t.noData}</p>
      ) : (
        <dl className="flex flex-col gap-3">
          {detail.fields.map((field) => (
            <div key={field.key}>
              <dt className="text-sm font-medium text-text-muted">{field.label}</dt>
              <dd className="text-base break-words whitespace-pre-wrap">{field.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <CardAppearances
        key={`${detail.entity.id} ${withoutScenes}`}
        lang={lang}
        entityId={detail.entity.id}
        dict={entitiesDict}
        errors={errors}
        structure={dict.structure}
        onOpenScene={onOpenScene}
      />
    </div>
  );
}

type AppearancesProps = {
  lang: Locale;
  entityId: string;
  dict: Dictionary["entities"];
  errors: Dictionary["errors"];
  structure: Dictionary["editor"]["structure"];
  onOpenScene: (bookId: string, sceneId: string) => void;
};

// Se piden solo al pulsar: gastan del mismo límite que la búsqueda.
function CardAppearances({ lang, entityId, dict, errors, structure, onOpenScene }: AppearancesProps) {
  const store = useAppearancesStore(entityId);
  const { open, result } = useAppearancesView(store);
  const toggle = useRef<HTMLButtonElement>(null);
  const listId = useId();
  return (
    <div className="flex flex-col gap-2">
      <button
        ref={toggle}
        type="button"
        onClick={store.toggle}
        aria-expanded={open}
        aria-controls={listId}
        className="flex min-h-10 items-center gap-1.5 self-start rounded-control border border-border bg-sheet px-4 text-left text-sm"
      >
        {open ? <CaretDown aria-hidden="true" size={16} /> : <CaretRight aria-hidden="true" size={16} />}
        {dict.appearancesTitle}
      </button>
      <div id={listId} role="region" aria-label={dict.appearancesTitle} hidden={!open} className={open ? "flex flex-col gap-2 text-sm" : undefined}>
        {open && (
          <AppearanceList
            state={result.phase === "idle" ? { phase: "loading" } : result}
            onRetry={() => {
              toggle.current?.focus(); // «Reintentar» desaparece al pulsarlo
              void store.retry();
            }}
            dict={dict}
            errors={errors}
            structure={structure}
            link={(bookId, sceneId, className, children) => (
              <a
                href={outsideSceneHref(lang, bookId, sceneId)}
                onClick={(event) => {
                  // Con Ctrl, Cmd o Mayús el navegador la abre aparte.
                  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
                  event.preventDefault();
                  onOpenScene(bookId, sceneId);
                }}
                className={className}
              >
                {children}
              </a>
            )}
          />
        )}
      </div>
    </div>
  );
}

type CardProps = {
  entity: Entity;
  /** El nombre de su tipo, si tiene. */
  type: string | undefined;
  expanded: boolean;
  highlighted: boolean;
  dict: Dictionary["editor"];
  onToggle: () => void;
  onHighlight: () => void;
  /** El contenido de la ficha desplegada. */
  children: ReactNode;
};

export function EntityCard({ entity, type, expanded, highlighted, dict, onToggle, onHighlight, children }: CardProps) {
  const bodyId = useId();
  const highlightLabel = fill(dict.entityPanel.highlightOne, { name: entity.name });

  return (
    // Una ficha borrada deja la lista: el foco pasa al panel, donde queda el aviso.
    <li ref={keepFocusInPanel} data-focus-home data-card={entity.id.toLowerCase()} className="flex flex-col">
      <div className="flex items-center gap-1">
        <h4 className="min-w-0 flex-1">
          <button
            type="button"
            data-card-toggle
            data-focus-target
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={bodyId}
            className="flex min-h-9 w-full items-center gap-1.5 rounded-control px-1 text-left hover:bg-sheet active:bg-divider"
          >
            {expanded ? <CaretDown aria-hidden="true" size={14} className="shrink-0" /> : <CaretRight aria-hidden="true" size={14} className="shrink-0" />}
            <span className={`min-w-0 break-words ${expanded ? "font-semibold" : ""}`}>{entity.name}</span>
            {type && <span className="ml-auto max-w-1/2 shrink-0 text-sm break-words text-text-muted">{type}</span>}
          </button>
        </h4>
        <button
          type="button"
          onClick={onHighlight}
          aria-pressed={highlighted}
          aria-label={highlightLabel}
          title={highlightLabel}
          className="inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-sheet active:bg-divider aria-pressed:bg-divider"
        >
          <Highlighter aria-hidden="true" size={18} weight={highlighted ? "fill" : "regular"} />
        </button>
      </div>
      <div id={bodyId} hidden={!expanded} className={expanded ? "py-2 pl-6" : undefined}>
        {expanded && children}
      </div>
    </li>
  );
}
