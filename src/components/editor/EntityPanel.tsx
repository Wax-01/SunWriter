"use client";

import { useEffect, useState } from "react";
import { ArrowSquareOut, X } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import type { ApiError } from "@/i18n/auth-errors";
import { entitiesApi, type Entity } from "@/lib/entities/client";
import { visibleFields, type VisibleField } from "@/lib/editor/entity-fields";
import { AppearanceList, useAppearances } from "../entities/Appearances";
import { Skeleton } from "../Skeleton";
import { useMentions, useMentionState } from "./mentions";

type Loaded = { id: string } & (
  | { phase: "ready"; entity: Entity; fields: VisibleField[] }
  /** `gone`: ya no existe. `elsewhere`: existe, pero no se puede usar en este libro. */
  | { phase: "gone" | "elsewhere" }
  | { phase: "error"; error: ApiError }
);

type Props = {
  lang: Locale;
  projectId: string;
  /** Lo que se lee tras «Editar» (abre otra pestaña). */
  newTab: string;
  entityId: string | null;
  /** Cambia cada vez que la ficha se vuelve a mostrar: se pide de nuevo. */
  turn: number;
  dict: Dictionary["editor"];
  errors: Dictionary["errors"];
  /** Solo donde el panel tapa el texto. */
  onClose: () => void;
  entitiesDict: Dictionary["entities"];
  /** Abre una escena en la que aparece la ficha. */
  onOpenScene: (bookId: string, sceneId: string) => void;
};

export function EntityPanel({ lang, projectId, newTab, entityId, turn, dict, errors, onClose, entitiesDict, onOpenScene }: Props) {
  const { store } = useMentions();
  const { entities } = useMentionState(store);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [again, setAgain] = useState(0);
  const t = dict.entityPanel;

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && setAgain((n) => n + 1);
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!entityId) return;
    let late = false; // ya se pidió otra: esta respuesta se descarta

    async function load(id: string) {
      const result = await entitiesApi.get(id);
      if (late) return;
      if (!result.ok) {
        if (result.error.status !== 404) return setLoaded({ id, phase: "error", error: result.error });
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
        return setLoaded({ id, phase: "error", error: store.lastError() ?? { status: 0, code: "network" } });
      }
      if (store.getState().status === "ready" && !listed()) return setLoaded({ id, phase: "elsewhere" });
      store.remember(entity);
      const template = await entitiesApi.getTemplate(entity.kind);
      if (late) return;
      if (!template.ok) return setLoaded({ id, phase: "error", error: template.error });
      setLoaded({ id, phase: "ready", entity, fields: visibleFields(entity, template.data.fields, t.fields) });
    }
    void load(entityId);
    return () => {
      late = true;
    };
  }, [entityId, turn, again, store, t.fields]);

  // Lo cargado de otra ficha no se muestra.
  const current = loaded && loaded.id === entityId ? loaded : null;
  const name = entities.find((e) => e.id.toLowerCase() === entityId?.toLowerCase())?.name;

  return (
    <div className="flex flex-col gap-3 p-3">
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

      {!entityId && (
        <div className="flex flex-col gap-2 text-sm">
          <p className="font-medium">{t.empty}</p>
          <p className="text-text-muted">{t.hint}</p>
        </div>
      )}

      {entityId && !current && (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{t.loading}</span>
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-5 w-full" />
          <Skeleton className="h-5 w-4/5" />
        </div>
      )}

      {current?.phase === "error" && (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p role="alert">{translateEntityError(errors, current.error)}</p>
          <button
            type="button"
            onClick={(event) => {
              // El botón desaparece al pulsarlo: el foco pasa al panel en vez de caer en la página.
              event.currentTarget.closest<HTMLElement>('[role="complementary"]')?.focus();
              setLoaded(null);
              setAgain((n) => n + 1);
            }}
            className="min-h-10 rounded-control border border-border bg-sheet px-4"
          >
            {dict.retry}
          </button>
        </div>
      )}

      {(current?.phase === "gone" || current?.phase === "elsewhere") && (
        <div role="status" className="flex flex-col gap-2 text-sm">
          <p className="font-medium">{current.phase === "gone" ? t.gone : t.elsewhere}</p>
          <p className="text-text-muted">{t.keptName}</p>
        </div>
      )}

      {current?.phase === "ready" && (
        <div className="flex flex-col gap-3">
          <div>
            <h3 className="text-lg font-semibold break-words">{name ?? current.entity.name}</h3>
            <p className="text-sm text-text-muted">
              {current.entity.kind === "character" ? dict.mentions.character : dict.mentions.place}
              {current.entity.series_id && ` · ${dict.mentions.fromSeries}`}
            </p>
            {/* En otra pestaña: la escena sigue como estaba. Al volver, el panel se pide de nuevo. */}
            <a
              href={`/${lang}/projects/${projectId}/entities/${current.entity.id}`}
              target="_blank"
              rel="noopener"
              className="inline-flex min-h-9 items-center gap-1.5 rounded-control font-medium text-accent underline underline-offset-4"
            >
              {t.edit}
              <ArrowSquareOut aria-hidden="true" size={16} />
              <span className="sr-only">{newTab}</span>
            </a>
          </div>
          {current.fields.length === 0 ? (
            <p className="text-sm text-text-muted">{t.noData}</p>
          ) : (
            <dl className="flex flex-col gap-3">
              {current.fields.map((field) => (
                <div key={field.key}>
                  <dt className="text-sm font-medium text-text-muted">{field.label}</dt>
                  <dd className="text-base break-words whitespace-pre-wrap">{field.value}</dd>
                </div>
              ))}
            </dl>
          )}
          <PanelAppearances
            key={current.entity.id}
            lang={lang}
            entityId={current.entity.id}
            dict={entitiesDict}
            errors={errors}
            structure={dict.structure}
            onOpenScene={onOpenScene}
          />
        </div>
      )}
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
function PanelAppearances({ entityId, dict, ...rest }: AppearancesProps) {
  const [asked, setAsked] = useState(false);
  if (asked) return <LoadedAppearances entityId={entityId} dict={dict} {...rest} />;
  return (
    <button
      type="button"
      onClick={(event) => {
        // El botón desaparece al pulsarlo: el foco pasa al panel en vez de caer en la página.
        event.currentTarget.closest<HTMLElement>('[role="complementary"]')?.focus();
        setAsked(true);
      }}
      className="min-h-10 self-start rounded-control border border-border bg-sheet px-4 text-left text-sm"
    >
      {dict.appearancesTitle}
    </button>
  );
}

function LoadedAppearances({ lang, entityId, dict, errors, structure, onOpenScene }: AppearancesProps) {
  const { state, retry } = useAppearances(entityId);
  return (
    <section aria-label={dict.appearancesTitle} className="flex flex-col gap-2 text-sm">
      <h4 className="font-semibold">{dict.appearancesTitle}</h4>
      <AppearanceList
        state={state}
        onRetry={retry}
        dict={dict}
        errors={errors}
        structure={structure}
        link={(bookId, sceneId, className, children) => (
          <a
            href={`/${lang}/projects/${bookId}?scene=${sceneId}`}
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
    </section>
  );
}
