"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { autoUpdate, computePosition, flip, offset, shift, size } from "@floating-ui/dom";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import type { Entity, EntityKind } from "@/lib/entities/client";
import type { MentionState } from "@/lib/editor/mention-store";

export type PickerOption = { type: "entity"; entity: Entity } | { type: "create"; kind: EntityKind; name: string };

export const optionId = (listId: string, index: number) => `${listId}-${index}`;

type Props = {
  listId: string;
  options: readonly PickerOption[];
  active: number;
  status: MentionState["status"];
  creating: boolean;
  /** Fallo al crear, ya traducido. */
  error: string | null;
  anchor: (() => DOMRect | null) | null | undefined;
  /** El texto: pulsar en él no cuenta como pulsar fuera. */
  editorElement: HTMLElement;
  dict: Dictionary["editor"]["mentions"];
  onActive: (index: number) => void;
  onPick: (option: PickerOption) => void;
  onOutside: () => void;
};

// La lista del `@`. El foco se queda en el texto: la opción elegida se anuncia con `aria-activedescendant`.
export function MentionPicker({ listId, options, active, status, creating, error, anchor, editorElement, dict, onActive, onPick, onOutside }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const results = options.filter((option) => option.type === "entity").length;

  // Debajo de la línea que se escribe, o encima si no cabe: nunca la tapa, y va fuera de cualquier recorte.
  useLayoutEffect(() => {
    const element = box.current;
    if (!element || !anchor) return;
    const reference = { getBoundingClientRect: () => anchor() ?? new DOMRect(), contextElement: editorElement };
    return autoUpdate(reference, element, () => {
      void computePosition(reference, element, {
        strategy: "fixed",
        placement: "bottom-start",
        middleware: [
          offset(6),
          flip({ padding: 8 }),
          shift({ padding: 8 }),
          size({
            padding: 8,
            apply: ({ availableHeight }) => void (element.style.maxHeight = `${Math.max(96, Math.min(320, availableHeight))}px`),
          }),
        ],
      }).then(({ x, y }) => Object.assign(element.style, { left: `${x}px`, top: `${y}px`, visibility: "visible" }));
    });
  }, [anchor, editorElement]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!box.current?.contains(target) && !editorElement.contains(target)) onOutside();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [editorElement, onOutside]);

  useEffect(() => {
    if (active >= 0) document.getElementById(optionId(listId, active))?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const message =
    status === "loading" ? dict.loading
    : status === "error" ? dict.loadError
    : results > 0 ? null
    : options.length > 0 ? dict.noResults
    : dict.noEntities;

  return createPortal(
    <div
      ref={box}
      // El clic no debe quitar el foco ni mover el cursor.
      onMouseDown={(event) => event.preventDefault()}
      className="fixed top-0 left-0 z-50 flex w-72 max-w-[calc(100vw-1rem)] flex-col overflow-y-auto rounded-control border border-border bg-sheet p-1 text-sm shadow-lg"
      style={{ visibility: "hidden" }}
    >
      {message && <p className="px-2 py-1.5 text-text-muted">{message}</p>}
      <div role="listbox" id={listId} aria-label={dict.list} aria-busy={creating}>
        {options.map((option, index) => (
          <div
            key={option.type === "entity" ? option.entity.id : option.kind}
            id={optionId(listId, index)}
            role="option"
            aria-selected={index === active}
            aria-disabled={creating || undefined}
            onMouseMove={() => index !== active && onActive(index)}
            onClick={() => onPick(option)}
            className="flex min-h-9 cursor-pointer items-center justify-between gap-3 rounded-control px-2 py-1 aria-disabled:cursor-progress aria-disabled:text-disabled-text aria-selected:bg-divider aria-selected:outline-2 aria-selected:-outline-offset-2 aria-selected:outline-focus aria-selected:outline-solid"
          >
            {option.type === "entity" ? (
              <>
                <span className="min-w-0 break-words">{option.entity.name}</span>
                <span className="shrink-0 text-text-muted">
                  {option.entity.kind === "character" ? dict.character : dict.place}
                  {option.entity.source === "series" && ` · ${dict.fromSeries}`}
                </span>
              </>
            ) : (
              <span className="min-w-0 font-medium break-words">
                {fill(option.kind === "character" ? dict.createCharacter : dict.createPlace, { name: option.name })}
              </span>
            )}
          </div>
        ))}
      </div>
      {creating && <p role="status" className="px-2 py-1.5 text-text-muted">{dict.creating}</p>}
      {error && <p role="alert" className="rounded-control border border-error bg-error-surface px-2 py-1.5">{error}</p>}
    </div>,
    document.body,
  );
}
