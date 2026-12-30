"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { entityEditApi, type Entity } from "@/lib/entities/client";
import { cardKind, groupName } from "@/lib/entities/groups";
import { Button, ButtonLink } from "../Button";
import { Skeleton } from "../Skeleton";
import { useGroups } from "./use-groups";

type Props = { lang: Locale; projectId: string; dict: Dictionary["entities"]; errors: Dictionary["errors"] };
type State = { phase: "loading" } | { phase: "ready"; entities: Entity[] } | { phase: "error"; error: ApiError };

export function EntityList({ lang, projectId, dict, errors }: Props) {
  const param = useSearchParams().get("group");
  const [state, setState] = useState<State>({ phase: "loading" });
  const [again, setAgain] = useState(0);
  const { groups, error: groupsError, reload } = useGroups(projectId);
  // Un grupo que no es de este libro (o ya borrado) no filtra nada.
  const filter = groups?.find((g) => g.id === param)?.id ?? null;

  useEffect(() => {
    let late = false;
    void entityEditApi.list(projectId).then((result) => {
      if (late) return;
      if (result.ok) return setState({ phase: "ready", entities: result.data.entities });
      // Si falla al volver a la pestaña, se conserva lo que ya se veía.
      setState((s) => (s.phase === "ready" ? s : { phase: "error", error: result.error }));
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

  // El filtro va en la URL: recargar y compartir la dirección lo conservan, sin volver a pedir la página.
  const choose = (group: string | null) =>
    window.history.replaceState(null, "", group ? `?group=${group}` : window.location.pathname);

  const failure = state.phase === "error" ? state.error : !groups ? groupsError : null;
  const ready = state.phase === "ready" && groups !== null;
  const shown = ready ? state.entities.filter((e) => !filter || e.group_id === filter) : [];
  const filters = [{ id: null as string | null, label: dict.all }, ...(groups ?? []).map((g) => ({ id: g.id, label: groupName(g, dict) }))];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label={dict.filterLabel} className="flex flex-wrap gap-1">
          {filters.map(({ id, label }) => (
            <button
              key={id ?? "all"}
              type="button"
              aria-pressed={filter === id}
              onClick={() => choose(id)}
              className="min-h-10 rounded-control px-3 text-base break-words hover:bg-sheet active:bg-divider aria-pressed:bg-divider aria-pressed:font-semibold aria-pressed:underline aria-pressed:underline-offset-4"
            >
              {label}
            </button>
          ))}
        </div>
        <ButtonLink href={`/${lang}/projects/${projectId}/entities/new${filter ? `?group=${filter}` : ""}`}>{dict.newTitle}</ButtonLink>
      </div>
      <Link href={`/${lang}/projects/${projectId}/groups`} className="self-start rounded-control text-accent underline underline-offset-4">
        {dict.manageGroups}
      </Link>

      {!ready && !failure && (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{dict.loading}</span>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}

      {failure && (
        <div className="flex flex-col items-start gap-3">
          <p role="alert">{translateEntityError(errors, failure)}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setState({ phase: "loading" });
              setAgain((n) => n + 1);
              void reload();
            }}
          >
            {dict.retry}
          </Button>
        </div>
      )}

      {ready &&
        (shown.length === 0 ? (
          <p className="text-base text-text-muted">{state.entities.length === 0 ? dict.empty : dict.emptyFiltered}</p>
        ) : (
          <ul className="divide-y divide-divider rounded-sheet border border-divider bg-sheet">
            {shown.map((entity) => (
              <li key={entity.id}>
                <Link
                  href={`/${lang}/projects/${projectId}/entities/${entity.id}`}
                  className="flex min-h-14 flex-col justify-center gap-0.5 px-4 py-2 hover:bg-surface active:bg-divider"
                >
                  <span className="text-base font-medium break-words">{entity.name}</span>
                  <span className="text-sm break-words text-text-muted">{cardKind(entity, groups, dict)}</span>
                </Link>
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}
