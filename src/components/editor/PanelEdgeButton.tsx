"use client";

import type { PointerEvent } from "react";
import { IdentificationCard, SidebarSimple } from "@phosphor-icons/react/ssr";
import { nearEdge, type Edge } from "@/lib/editor/panel-edge";

function track(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch") return;
  const zone = event.currentTarget;
  // Sin nada pulsado no hay arrastre, aunque la pulsación se haya soltado sin avisar.
  if (!event.buttons) delete zone.dataset.dragging;
  // Mientras se arrastra para seleccionar no aparecen; si la pulsación es sobre el propio botón, se deja como está.
  if (event.buttons) {
    if (!(event.target as Element).closest("[data-edge-button]")) delete zone.dataset.near;
    return;
  }
  const side = nearEdge(event.clientX, zone.getBoundingClientRect());
  if (side) zone.dataset.near = side;
  else delete zone.dataset.near;
}

// Un arrastre que empieza en el texto deja los botones sin puntero hasta que se suelte: donde están siempre visibles, pasar
// por encima de uno haría saltar la selección hasta el principio o el final del libro. Se escucha en la ventana porque se
// puede soltar fuera de la zona, o fuera de la propia ventana.
function startDrag(event: PointerEvent<HTMLElement>) {
  if (event.pointerType === "touch" || event.button !== 0 || (event.target as Element).closest("[data-edge-button]")) return;
  const zone = event.currentTarget;
  const events = ["pointerup", "pointercancel", "blur"];
  const end = () => {
    delete zone.dataset.dragging;
    for (const name of events) window.removeEventListener(name, end);
  };
  zone.dataset.dragging = "";
  for (const name of events) window.addEventListener(name, end);
}

/**
 * Para la zona que se desplaza, que además lleva la clase `group/edges`. Qué borde está cerca se anota en un atributo,
 * sin estado: mover el ratón no vuelve a pintar el editor.
 */
export const edgeTracking = {
  onPointerDownCapture: startDrag,
  onPointerMove: track,
  onPointerLeave: (event: PointerEvent<HTMLElement>) => delete event.currentTarget.dataset.near,
};

// Cada botón va dentro de la zona, para que la rueda y el dedo que empiezan sobre él la desplacen. Su franja se pega al
// centro y no ocupa alto (el margen negativo compensa el suyo); el margen lateral la lleva hasta el borde, ya sin contar
// la barra de desplazamiento. La izquierda va antes del texto y la derecha después, que es también el orden de Tab.
const sides: Record<Edge, { strip: string; button: string; Icon: typeof SidebarSimple }> = {
  left: {
    strip: "top-[calc(50%-1.5rem)] -mb-12 justify-start",
    button: "rounded-r-control border-l-0 group-data-[near=left]/edges:pointer-events-auto group-data-[near=left]/edges:opacity-100",
    Icon: SidebarSimple,
  },
  right: {
    strip: "bottom-[calc(50%-1.5rem)] -mt-12 justify-end",
    button: "rounded-l-control border-r-0 group-data-[near=right]/edges:pointer-events-auto group-data-[near=right]/edges:opacity-100",
    Icon: IdentificationCard,
  },
};

type Props = {
  side: Edge;
  label: string;
  onClick: () => void;
  /** En qué anchos existe. */
  className: string;
};

/**
 * El botón que abre un panel desde su borde. Oculto pero alcanzable con Tab: se ve al acercar el ratón, al recibir el
 * foco y, en dispositivos con pantalla táctil, siempre.
 */
export function PanelEdgeButton({ side, label, onClick, className }: Props) {
  const { strip, button, Icon } = sides[side];
  return (
    <div className={`pointer-events-none sticky z-10 -mx-2 flex h-12 sm:-mx-4 ${strip} ${className}`}>
      <button
        type="button"
        data-edge-button
        onClick={onClick}
        aria-label={label}
        title={label}
        className={`pointer-events-none inline-flex h-12 w-6 items-center justify-center border border-border bg-sheet opacity-0 transition-opacity duration-(--duration-state) ease-(--ease-state) hover:bg-surface focus-visible:pointer-events-auto focus-visible:opacity-100 focus-visible:-outline-offset-2 active:bg-divider any-pointer-coarse:pointer-events-auto any-pointer-coarse:opacity-100 group-data-dragging/edges:pointer-events-none! ${button}`}
      >
        <Icon aria-hidden="true" size={16} />
      </button>
    </div>
  );
}
