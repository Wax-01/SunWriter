"use client";

import { useId, useState } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CaretDown, DotsSixVertical } from "@phosphor-icons/react/ssr";
import { DemoButton } from "@/components/demo/DemoButton";
import { fill } from "@/i18n/format";
import type { FeatureListProps } from "./FeatureList";
import { FeatureRow, FeatureTitle, featureHandleClasses, featureMainClasses } from "./FeatureRow";
import { featureIds, reorder, type FeatureId } from "./features";

// Las filas se arrastran por su asa (ratón, dedo o teclado) y se pulsan para abrir su ficha. Solo el asa impide
// el desplazamiento táctil.
export function FeatureSorter(props: FeatureListProps) {
  const { dict } = props;
  const [order, setOrder] = useState<readonly FeatureId[]>(featureIds);
  const [openId, setOpenId] = useState<FeatureId | null>(null);
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const say = (template: string, active: unknown, over?: unknown) =>
    fill(template, {
      title: dict.items[active as FeatureId].title,
      n: order.indexOf(over as FeatureId) + 1,
      total: order.length,
    });
  const announcements: Announcements = {
    onDragStart: ({ active }) => say(dict.dragStart, active.id),
    onDragOver: ({ active, over }) => (over ? say(dict.dragOver, active.id, over.id) : undefined),
    onDragEnd: ({ active, over }) => (over ? say(dict.dragEnd, active.id, over.id) : say(dict.dragCancel, active.id)),
    onDragCancel: ({ active }) => say(dict.dragCancel, active.id),
  };

  return (
    <>
      <p className="feature-hint mb-3 text-base text-text-muted">{dict.hint}</p>
      <DndContext
        id={contextId}
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={({ active, over }) => setOrder((current) => reorder(current, active.id, over?.id))}
        accessibility={{ announcements, screenReaderInstructions: { draggable: dict.dragInstructions } }}
      >
        <SortableContext items={[...order]} strategy={verticalListSortingStrategy}>
          <ul className="divide-y divide-border border-y border-border text-lg">
            {order.map((id) => (
              <Feature key={id} id={id} open={openId === id} onToggle={() => setOpenId(openId === id ? null : id)} {...props} />
            ))}
          </ul>
        </SortableContext>
      </DndContext>
    </>
  );
}

type FeatureProps = FeatureListProps & { id: FeatureId; open: boolean; onToggle: () => void };

function Feature({ id, open, onToggle, lang, dict, demo, errors }: FeatureProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const panelId = useId();
  const { title, body } = dict.items[id];
  const soon = id === "outline";

  return (
    <li
      ref={setNodeRef}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={isDragging ? "relative z-10 rounded-control bg-sheet outline outline-border" : "relative"}
    >
      <FeatureRow
        handle={
          <button
            type="button"
            ref={setActivatorNodeRef}
            {...attributes}
            {...listeners}
            aria-roledescription={undefined}
            aria-label={fill(dict.drag, { title })}
            className={`${featureHandleClasses} cursor-grab touch-none rounded-control text-text-muted hover:bg-sheet`}
          >
            <DotsSixVertical aria-hidden="true" size={20} />
          </button>
        }
        main={
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={onToggle}
            className={`${featureMainClasses} cursor-pointer hover:underline hover:underline-offset-4`}
          >
            <FeatureTitle title={title} soon={soon ? dict.comingSoon : undefined} />
            <CaretDown aria-hidden="true" size={20} className={`w-5 shrink-0 ${open ? "rotate-180" : ""}`} />
          </button>
        }
      >
        <div id={panelId} hidden={!open}>
          {open && (
            // Aquí irá el vídeo de la función cuando exista.
            <div className="flex flex-col items-start gap-3 pb-4 pl-12 text-base">
              <p>{body}</p>
              {!soon && <DemoButton lang={lang} dict={demo} errors={errors} label={demo.start} />}
            </div>
          )}
        </div>
      </FeatureRow>
    </li>
  );
}
