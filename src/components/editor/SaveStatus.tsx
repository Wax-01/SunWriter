"use client";

import { useState, useSyncExternalStore } from "react";
import { ArrowsClockwise, CheckCircle, CircleDashed, CloudSlash, WarningCircle } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { SaverState, SaveStatus as Status, SceneSaver } from "@/lib/editor/autosave";

const idle: SaverState = { status: "saved", dirty: false, conflict: null, error: null };
const noSubscribe = () => () => {};

export function useSaverState(saver: SceneSaver | null): SaverState {
  return useSyncExternalStore(
    saver?.subscribe ?? noSubscribe,
    () => saver?.getState() ?? idle,
    () => idle,
  );
}

const icons: Record<Status, typeof CheckCircle> = {
  saved: CheckCircle,
  pending: CircleDashed,
  saving: ArrowsClockwise,
  offline: CloudSlash,
  error: WarningCircle,
  unauthenticated: WarningCircle,
  gone: WarningCircle,
  rejected: WarningCircle,
  conflict: WarningCircle,
};

const quiet: readonly Status[] = ["pending", "saving"];

// El único elemento destacado de la barra. Se anuncia sin interrumpir, y solo lo que importa: «sin guardar» y
// «guardando» no, para que el lector de pantalla no hable a cada pausa.
export function SaveStatus({ status, dict }: { status: Status; dict: Dictionary["editor"]["status"] }) {
  const [announced, setAnnounced] = useState(dict[status]);
  if (!quiet.includes(status) && announced !== dict[status]) setAnnounced(dict[status]);
  const Icon = icons[status];
  const bad = !quiet.includes(status) && status !== "saved";
  return (
    <div
      className={`flex shrink-0 items-center gap-1 rounded-control border px-2 py-1 text-sm font-medium ${bad ? "border-error bg-error-surface" : "border-border bg-sheet"}`}
    >
      <Icon aria-hidden="true" size={16} className={bad ? "text-error" : status === "saved" ? "text-success" : "text-text-muted"} />
      {/* En estrecho no cabe: queda el icono, y el texto se sigue anunciando desde la región de abajo. */}
      <span aria-hidden="true" className="max-sm:hidden">
        {dict[status]}
      </span>
      <span role="status" aria-live="polite" className="sr-only">
        {announced}
      </span>
    </div>
  );
}
