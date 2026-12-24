"use client";

// Lo que comparten las menciones de la pantalla: las fichas del libro y qué pasa al activar una.
import { createContext, useContext, useSyncExternalStore, type ReactNode } from "react";
import type { MentionState, MentionStore } from "@/lib/editor/mention-store";

export type Mentions = {
  store: MentionStore;
  /** Abre la ficha en el panel. */
  activate: (entityId: string) => void;
  /** Explicación de una mención sin ficha disponible. */
  unavailable: string;
};

const MentionContext = createContext<Mentions | null>(null);

export function MentionProvider({ value, children }: { value: Mentions; children: ReactNode }) {
  return <MentionContext.Provider value={value}>{children}</MentionContext.Provider>;
}

export function useMentions(): Mentions {
  const value = useContext(MentionContext);
  if (!value) throw new Error("Falta MentionProvider");
  return value;
}

export function useMentionState(store: MentionStore): MentionState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

/** Los nombres actuales por id, al día. */
export function useMentionNames(): ReadonlyMap<string, string> {
  const { store } = useMentions();
  return useSyncExternalStore(store.subscribe, store.names, store.names);
}

/** Una mención en un texto sin editor. Con el teclado se llega a ella entrando en la escena. */
export function MentionText({ id, label }: { id: string; label: string }) {
  const { store, activate, unavailable } = useMentions();
  useMentionState(store);
  const { name, missing, highlighted } = store.lookup(id, label);
  return (
    <span
      className="mention cursor-pointer"
      data-mention={id}
      data-missing={missing || undefined}
      data-highlighted={highlighted || undefined}
      title={missing ? unavailable : undefined}
      onClick={(event) => {
        if (window.getSelection()?.isCollapsed === false) return; // se estaba seleccionando texto
        event.stopPropagation(); // abrir la ficha no entra en la escena
        activate(id);
      }}
    >
      {name}
    </span>
  );
}
