"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import { panelViewKey, parsePanelView, type PanelView } from "@/lib/editor/panel-view";

/** Lo cambiado en esta pestaña. Vale aunque `localStorage` no esté (modo privado, permisos, sin espacio). */
const written = new Map<string, string>();
const listeners = new Set<() => void>();

function read(key: string) {
  const known = written.get(key);
  if (known !== undefined) return known;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** La vista del panel de un libro y cómo cambiarla. En el servidor y al hidratar es la de la primera vez. */
export function usePanelView(projectId: string) {
  const key = panelViewKey(projectId);
  const raw = useSyncExternalStore(subscribe, () => read(key), () => null);
  const view = useMemo(() => parsePanelView(raw), [raw]);
  const change = useCallback(
    (next: (view: PanelView) => PanelView) => {
      const before = parsePanelView(read(key));
      const after = next(before);
      if (after === before) return;
      const text = JSON.stringify(after);
      written.set(key, text);
      try {
        window.localStorage.setItem(key, text);
      } catch {
        // Se recuerda solo mientras siga abierta la pestaña.
      }
      for (const listener of listeners) listener();
    },
    [key],
  );
  return [view, change] as const;
}
