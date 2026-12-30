"use client";

import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

type ModalProps = {
  title: string;
  children: ReactNode;
  /** Escape lo cierra. Sin ella solo se sale por sus botones (ni Escape ni al pulsar fuera). */
  onCancel?: () => void;
};

// Diálogo nativo modal que se monta al abrirlo: atrapa el foco y, al desmontarlo, lo devuelve a quien lo abrió.
export function Modal({ title, children, onCancel }: ModalProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useLayoutEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !onCancel) event.preventDefault();
      }}
      onCancel={(event) => {
        event.preventDefault();
        onCancel?.();
      }}
      // Chrome puede cerrarlo sin preguntar (Escape dos veces). El aviso llega tarde: si ya se volvió a abrir, no cuenta.
      onClose={() => {
        const dialog = ref.current;
        if (!dialog || dialog.open) return;
        if (onCancel) onCancel();
        else dialog.showModal();
      }}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-sheet border border-border bg-sheet p-4 text-text backdrop:bg-black/50 sm:p-6"
    >
      <div className="flex flex-col gap-4">
        <h2 id={titleId} className="text-lg font-semibold break-words">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
