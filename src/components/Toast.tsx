"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "@phosphor-icons/react/ssr";
import { mayTakeFocus } from "@/lib/editor/focus";

type ToastProps = {
  message: string;
  actionLabel: string;
  dismissLabel: string;
  onAction: () => void;
  onDismiss: () => void;
  /** Llevar el foco a la acción al aparecer: solo si la persona no está en otro sitio. */
  takeFocus: boolean;
  duration?: number;
  /** Algo que pidió este aviso sigue en marcha: no se va solo. */
  hold?: boolean;
};

// Aviso temporal con una acción. El tiempo se detiene mientras tenga el foco o el cursor encima (WCAG 2.2.1).
export function Toast({ message, actionLabel, dismissLabel, onAction, onDismiss, takeFocus, duration = 10_000, hold = false }: ToastProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const remaining = useRef(duration);
  const action = useRef<HTMLButtonElement>(null);
  const dismiss = useRef(onDismiss);
  const paused = hovered || focused || hold;

  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);

  // Lo que se borró ya no está donde estaba el foco: se lleva a la acción. Se vuelve a mirar al aparecer, porque la
  // persona pudo moverse entretanto. El aviso lo anuncia una región `aria-live` de quien lo muestra, con foco o sin él.
  useEffect(() => {
    if (takeFocus && mayTakeFocus<Node>(document.activeElement, document.body)) action.current?.focus();
  }, [takeFocus]);

  useEffect(() => {
    if (paused) return;
    const started = Date.now();
    const timer = setTimeout(() => dismiss.current(), remaining.current);
    return () => {
      clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started));
    };
  }, [paused]);

  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      // Solo el foco del teclado detiene el tiempo: tras borrar con el ratón, el foco puesto por código no cuenta.
      onFocus={(event) => setFocused(event.target.matches(":focus-visible"))}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      className="fixed inset-x-4 bottom-4 z-30 mx-auto flex max-w-md items-center gap-3 rounded-sheet border border-border bg-sheet p-3 text-base text-text"
    >
      <p className="min-w-0 flex-1">
        {message}
      </p>
      <button
        ref={action}
        type="button"
        onClick={onAction}
        className="min-h-10 rounded-control px-3 font-medium text-accent underline underline-offset-4 hover:bg-surface"
      >
        {actionLabel}
      </button>
      <button type="button" onClick={onDismiss} aria-label={dismissLabel} className="inline-flex size-9 items-center justify-center rounded-control hover:bg-surface">
        <X aria-hidden="true" size={18} />
      </button>
    </div>
  );
}
