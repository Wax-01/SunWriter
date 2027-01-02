"use client";

// La pantalla base de la escaleta: pide los datos, ofrece las vistas y monta la elegida.
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import { translateOutlineError } from "@/i18n/outline-errors";
import { outlineApi, type BookOutline } from "@/lib/outline/client";
import { Button } from "../Button";
import { Skeleton } from "../Skeleton";
import { OUTLINE_VIEWS, type OutlineViewId } from "./view-ids";
import { OUTLINE_VIEW_COMPONENTS, type OutlineDict } from "./views";

type Props = { lang: Locale; projectId: string; view: OutlineViewId; dict: OutlineDict };

export function OutlineScreen({ lang, projectId, view, dict }: Props) {
  const t = dict.outline;
  const [outline, setOutline] = useState<BookOutline | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  /** La última petición: solo su respuesta se aplica. */
  const asked = useRef(0);

  const reload = useCallback(async () => {
    const turn = ++asked.current;
    const result = await outlineApi.get(projectId);
    if (turn !== asked.current) return;
    if (!result.ok) return setError(result.error); // lo que ya se veía se conserva
    setError(null);
    setOutline(result.data);
  }, [projectId]);

  // Se pide al mostrar la página y al volver a la pestaña: pudo cambiar en el editor.
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && void reload();
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reload]);

  const View = OUTLINE_VIEW_COMPONENTS[view];
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label={t.viewsLabel}>
        <ul className="flex flex-wrap gap-2">
          {OUTLINE_VIEWS.map((id) => (
            <li key={id}>
              <Link
                href={`/${lang}/projects/${projectId}/outline?view=${id}`}
                aria-current={id === view ? "page" : undefined}
                className="inline-flex min-h-9 items-center rounded-control border border-border px-3 text-sm hover:bg-surface active:bg-divider aria-[current=page]:bg-surface aria-[current=page]:font-semibold"
              >
                {t.views[id]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {outline ? (
        <View lang={lang} outline={outline} reload={reload} dict={dict} />
      ) : error ? (
        <div className="flex flex-col items-start gap-3">
          <p role="alert">{translateOutlineError(dict.errors, error)}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setError(null);
              void reload();
            }}
          >
            {t.retry}
          </Button>
        </div>
      ) : (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{t.loading}</span>
          <Skeleton className="h-28 w-full" />
          <Skeleton className="h-28 w-full" />
        </div>
      )}
    </div>
  );
}
