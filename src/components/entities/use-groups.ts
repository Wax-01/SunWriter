"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ApiError } from "@/i18n/auth-errors";
import { entityEditApi, type Group } from "@/lib/entities/client";

type Result = Awaited<ReturnType<typeof entityEditApi.listGroups>>;

/** Los grupos de un libro (o de su saga). Se piden al mostrar la página, al volver a la pestaña y con `reload`. */
export function useGroups(projectId: string) {
  const [groups, setGroups] = useState<Group[] | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  /** La última petición: solo su respuesta se aplica. */
  const asked = useRef(0);

  const apply = useCallback((turn: number, result: Result) => {
    if (turn !== asked.current) return;
    if (!result.ok) return setError(result.error); // si ya se veían, se conservan
    setError(null);
    setGroups(result.data.groups);
  }, []);

  const reload = useCallback(async () => {
    const turn = ++asked.current;
    apply(turn, await entityEditApi.listGroups(projectId));
  }, [apply, projectId]);

  useEffect(() => {
    let late = false;
    const load = () => {
      const turn = ++asked.current;
      void entityEditApi.listGroups(projectId).then((result) => !late && apply(turn, result));
    };
    const onVisible = () => document.visibilityState === "visible" && load();
    load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      late = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [apply, projectId]);

  return { groups, error, reload };
}
