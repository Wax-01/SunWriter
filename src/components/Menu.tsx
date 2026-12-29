"use client";

import { useId, useLayoutEffect, useRef, type ReactNode, type ToggleEvent } from "react";

type MenuProps = {
  /** Nombre del botón para los lectores de pantalla. */
  label: string;
  trigger: ReactNode;
  children: (close: () => void) => ReactNode;
  className?: string;
  /** El panel se cerró, por cualquier vía. */
  onClose?: () => void;
};

export const menuItemClasses =
  "flex min-h-9 w-full items-center gap-2 rounded-control px-3 text-left text-sm hover:bg-surface active:bg-divider " +
  "disabled:cursor-not-allowed disabled:text-disabled-text disabled:hover:bg-transparent";

// Panel flotante sobre `popover`: va en la capa superior (ningún contenedor lo recorta) y el navegador lo cierra
// con Escape o al pulsar fuera. Dentro van botones normales, que se recorren con Tab.
export function Menu({ label, trigger, children, className = "", onClose }: MenuProps) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = panel.current;
    return () => element?.hidePopover();
  }, []);

  function place(event: ToggleEvent<HTMLDivElement>) {
    if (event.newState === "closed") return onClose?.();
    const element = panel.current;
    const anchor = button.current?.getBoundingClientRect();
    if (!element || !anchor) return;
    const { offsetWidth: width, offsetHeight: height } = element;
    element.style.left = `${Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8))}px`;
    element.style.top = `${anchor.bottom + height + 8 > window.innerHeight ? Math.max(8, anchor.top - height - 4) : anchor.bottom + 4}px`;
  }

  const close = () => document.getElementById(id)?.hidePopover();

  return (
    <>
      <button
        ref={button}
        type="button"
        popoverTarget={id}
        aria-label={label}
        className={`inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-surface active:bg-divider ${className}`}
      >
        {trigger}
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        onToggle={place}
        className="fixed inset-auto m-0 max-h-[calc(100dvh-1rem)] min-w-44 max-w-[calc(100vw-1rem)] overflow-x-hidden overflow-y-auto rounded-sheet border border-border bg-sheet p-1 text-text"
      >
        {children(close)}
      </div>
    </>
  );
}
