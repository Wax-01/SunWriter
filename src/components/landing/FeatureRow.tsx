import type { ReactNode } from "react";

/** Clases de la zona pulsable de una fila: las mismas antes y después de cargar la lista, para que nada salte. */
export const featureMainClasses = "flex min-h-12 min-w-0 flex-1 items-center gap-3 rounded-control py-3 text-left";
export const featureHandleClasses = "feature-handle flex w-11 shrink-0 items-center justify-center self-stretch";

export function FeatureTitle({ title, soon }: { title: string; soon?: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4">
      <span>{title}</span>
      {soon && <strong className="text-base font-semibold text-text-muted">{soon}</strong>}
    </span>
  );
}

export function FeatureRow({ handle, main, children }: { handle: ReactNode; main: ReactNode; children?: ReactNode }) {
  return (
    <>
      <div className="flex items-center gap-1">
        {handle}
        {main}
      </div>
      {children}
    </>
  );
}
