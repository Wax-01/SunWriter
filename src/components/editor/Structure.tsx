"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import {
  ArrowDown, ArrowsInLineVertical, ArrowsOutLineVertical, ArrowUp, CaretDown, CaretRight, DotsSixVertical, DotsThree, Eye,
  EyeSlash, Note, NotePencil, PencilSimple, Plus, TextT, Trash,
} from "@phosphor-icons/react/ssr";
import type { Icon as IconType } from "@phosphor-icons/react";
import { fill } from "@/i18n/format";
import { ChapterName } from "../ChapterName";
import { chapterLabels, chapterWords, spokenNumbering } from "@/lib/editor/chapter-label";
import { pagesText, totalWords, type LiveCounts } from "@/lib/editor/pages";
import { toggle, type PanelView } from "@/lib/editor/panel-view";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { Outline, OutlineChapter, SceneMeta } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { Menu, menuItemClasses } from "../Menu";

export type Kind = "chapter" | "scene";

export type StructureActions = {
  onSelect: (sceneId: string) => void;
  onEdit: (id: string | null) => void;
  /** Se dejó de editar con Escape: el título que no se pudo guardar se descarta. */
  onCancelRename: (id: string) => void;
  onRename: (kind: Kind, id: string, title: string) => void;
  onCreateChapter: () => void;
  onCreateScene: (chapterId: string) => void;
  onMove: (kind: Kind, ids: string[], id: string, toIndex: number) => void;
  onDelete: (kind: Kind, id: string) => void;
  /** Se pulsó un capítulo: el texto va hasta él. */
  onShowChapter: (id: string) => void;
  onEditTitle: (id: string) => void;
  onEditDescription: (id: string) => void;
  onRemoveDescription: (id: string) => void;
};

type MenuEntry = { text: string; Icon: IconType; disabled?: boolean; run: () => void };

type StructureProps = StructureActions & {
  outline: Outline;
  openId: string | null;
  editingId: string | null;
  /** Lo escrito en los títulos que no se pudieron guardar: el campo se reabre con ello. */
  draftTitles: ReadonlyMap<string, { title: string }>;
  /** Palabras en vivo de las escenas con texto sin guardar y de la abierta. */
  liveWords: LiveCounts;
  /** Qué capítulos están contraídos y si se ven las descripciones. */
  view: PanelView;
  onViewChange: (next: (view: PanelView) => PanelView) => void;
  dict: Dictionary["editor"];
};

function TitleInput({ value, label, onDone }: { value: string; label: string; onDone: (title: string | null) => void }) {
  const [title, setTitle] = useState(value);
  const finished = useRef(false);
  const finish = (result: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(result);
  };
  return (
    <input
      autoFocus
      aria-label={label}
      value={title}
      maxLength={200}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setTitle(event.target.value)}
      onBlur={() => finish(title.trim())}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation(); // Escape aquí no cierra el panel
        finish(event.key === "Enter" ? title.trim() : null);
      }}
      className="min-h-9 min-w-0 flex-1 rounded-control border border-border bg-sheet px-2 text-sm"
    />
  );
}

type RowProps = {
  id: string;
  kind: Kind;
  title: string;
  storedTitle: string;
  draftTitle: string | undefined;
  ids: string[];
  editing: boolean;
  dict: Dictionary["editor"]["structure"];
  actions: StructureActions;
  /** Va entre el asa y el nombre: la flecha de un capítulo. */
  lead?: ReactNode;
  /** El botón (o texto) que ocupa la fila cuando no se está renombrando. Lleva `data-row-main`. */
  label: ReactNode;
  children?: ReactNode;
  /** Opciones propias de la fila, después de «Renombrar». */
  extra?: MenuEntry[];
};

function SortableRow({ id, kind, title, storedTitle, draftTitle, ids, editing, dict, actions, lead, label, children, extra = [] }: RowProps) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const index = ids.indexOf(id);
  const row = useRef<HTMLDivElement>(null);
  const refocus = useRef(false);

  useEffect(() => {
    if (!editing && refocus.current) {
      refocus.current = false;
      row.current?.querySelector<HTMLElement>("[data-row-main]")?.focus();
    }
  }, [editing]);

  return (
    <li
      ref={setNodeRef}
      data-row={id}
      style={{ transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition }}
      className={isDragging ? "relative z-10 rounded-control bg-sheet outline outline-border" : "relative"}
    >
      <div ref={row} data-row-head={id} className="flex items-center gap-0.5">
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-roledescription={undefined}
          aria-label={fill(dict.drag, { title })}
          disabled={ids.length < 2 || editing}
          className="inline-flex h-9 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-control text-text-muted hover:bg-sheet disabled:invisible"
        >
          <DotsSixVertical aria-hidden="true" size={16} />
        </button>
        {lead}
        {editing ? (
          <TitleInput
            value={draftTitle ?? storedTitle}
            label={kind === "chapter" ? dict.chapterTitleLabel : dict.sceneTitleLabel}
            onDone={(next) => {
              // Solo si se terminó con el teclado: al salir con el ratón, el foco ya está donde se pulsó.
              refocus.current = document.activeElement instanceof HTMLInputElement;
              actions.onEdit(null);
              if (next !== null && next !== storedTitle) actions.onRename(kind, id, next);
              else actions.onCancelRename(id);
            }}
          />
        ) : (
          label
        )}
        <Menu label={fill(dict.actions, { title })} trigger={<DotsThree aria-hidden="true" size={20} weight="bold" />}>
          {(close) => {
            const items: MenuEntry[] = [
              { text: dict.rename, Icon: PencilSimple, run: () => actions.onEdit(id) },
              ...extra,
              { text: dict.moveUp, Icon: ArrowUp, disabled: index <= 0, run: () => actions.onMove(kind, ids, id, index - 1) },
              { text: dict.moveDown, Icon: ArrowDown, disabled: index >= ids.length - 1, run: () => actions.onMove(kind, ids, id, index + 1) },
              { text: dict.remove, Icon: Trash, run: () => actions.onDelete(kind, id) },
            ];
            return items.map(({ text, Icon, disabled, run }) => (
              <button
                key={text}
                type="button"
                disabled={disabled}
                className={menuItemClasses}
                onClick={() => {
                  close();
                  run();
                }}
              >
                <Icon aria-hidden="true" size={16} />
                {text}
              </button>
            ));
          }}
        </Menu>
      </div>
      {children}
    </li>
  );
}

/** Una lista que se reordena. Cada una tiene su propio contexto: así nada salta de un capítulo a otro. */
function SortableList({
  items,
  kind,
  dict,
  onMove,
  children,
  className,
}: {
  items: { id: string; title: string }[];
  kind: Kind;
  dict: Dictionary["editor"]["structure"];
  onMove: StructureActions["onMove"];
  children: ReactNode;
  className?: string;
}) {
  const contextId = useId();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = items.map((i) => i.id);
  const titleOf = (id: unknown) => items.find((i) => i.id === id)?.title ?? "";
  const say = (template: string, active: unknown, over: unknown) =>
    fill(template, { title: titleOf(active), n: ids.indexOf(String(over)) + 1, total: ids.length });
  const announcements: Announcements = {
    onDragStart: ({ active }) => fill(dict.dragStart, { title: titleOf(active.id) }),
    onDragOver: ({ active, over }) => (over ? say(dict.dragOver, active.id, over.id) : undefined),
    onDragEnd: ({ active, over }) => (over ? say(dict.dragEnd, active.id, over.id) : fill(dict.dragCancel, { title: titleOf(active.id) })),
    onDragCancel: ({ active }) => fill(dict.dragCancel, { title: titleOf(active.id) }),
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (over) onMove(kind, ids, String(active.id), ids.indexOf(String(over.id)));
  }

  return (
    <DndContext
      id={contextId}
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={onDragEnd}
      accessibility={{ announcements, screenReaderInstructions: { draggable: dict.dragInstructions } }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className={className}>{children}</ul>
      </SortableContext>
    </DndContext>
  );
}

export function Structure({
  outline, openId, editingId, draftTitles, liveWords, view, onViewChange, dict, ...actions
}: StructureProps) {
  const t = dict.structure;
  // Sin escenas solo se ven los capítulos (ADR 0023).
  const withoutScenes = outline.project.without_scenes;
  const names = chapterLabels(outline.chapters, outline.project.chapter_numbering, chapterWords(t));
  const spoken = chapterLabels(outline.chapters, spokenNumbering(outline.project.chapter_numbering), chapterWords(t));
  /** Con «Capítulo» aunque a la vista solo vaya el número. */
  const chapterTitle = (c: OutlineChapter) => spoken.get(c.id)!;
  const collapsed = new Set(view.collapsed);
  const scenesId = useId();
  const sceneTitle = (s: SceneMeta) => s.title || t.untitledScene;
  const chapterIds = outline.chapters.map((c) => c.id);
  const typed = (id: string) => draftTitles.get(id)?.title;
  const words = (scene: SceneMeta) => liveWords.get(scene.id) ?? scene.word_count;
  const anyExpanded = chapterIds.some((id) => !collapsed.has(id));
  const toolButton = "inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-sheet active:bg-divider";

  return (
    <nav aria-label={t.title} className="flex flex-col gap-3 p-2">
      <div className="flex items-center gap-1">
        <p className="min-w-0 flex-1 px-2 text-sm text-text-muted">
          {fill(dict.pages.total, { pages: pagesText(totalWords(outline.chapters.flatMap((c) => c.scenes), liveWords), dict.pages) })}
        </p>
        {chapterIds.length > 0 && !withoutScenes && (
          <button
            type="button"
            onClick={() => onViewChange((v) => ({ ...v, collapsed: anyExpanded ? chapterIds : [] }))}
            aria-label={anyExpanded ? t.collapseAll : t.expandAll}
            title={anyExpanded ? t.collapseAll : t.expandAll}
            className={toolButton}
          >
            {anyExpanded ? <ArrowsInLineVertical aria-hidden="true" size={18} /> : <ArrowsOutLineVertical aria-hidden="true" size={18} />}
          </button>
        )}
        <button
          type="button"
          onClick={() => onViewChange((v) => ({ ...v, descriptions: !v.descriptions }))}
          aria-pressed={view.descriptions}
          aria-label={t.showDescriptions}
          title={t.showDescriptions}
          className={`${toolButton} aria-pressed:bg-selected`}
        >
          {view.descriptions ? <Eye aria-hidden="true" size={18} /> : <EyeSlash aria-hidden="true" size={18} />}
        </button>
      </div>
      {outline.chapters.length === 0 && <p className="px-2 text-base text-text-muted">{t.emptyBook}</p>}
      <SortableList
        kind="chapter"
        dict={t}
        onMove={actions.onMove}
        items={outline.chapters.map((c) => ({ id: c.id, title: chapterTitle(c) }))}
        className="flex flex-col gap-3"
      >
        {outline.chapters.map((chapter) => {
          const sceneIds = chapter.scenes.map((s) => s.id);
          const open = !collapsed.has(chapter.id);
          const current = withoutScenes && sceneIds.includes(openId ?? "");
          const chapterWordCount = totalWords(chapter.scenes, liveWords);
          return (
            <SortableRow
              key={chapter.id}
              id={chapter.id}
              kind="chapter"
              title={chapterTitle(chapter)}
              storedTitle={chapter.title}
              draftTitle={typed(chapter.id)}
              ids={chapterIds}
              editing={editingId === chapter.id}
              dict={t}
              actions={actions}
              extra={[
                { text: t.titleAndNumber, Icon: TextT, run: () => actions.onEditTitle(chapter.id) },
                {
                  text: chapter.description ? t.editDescription : t.addDescription,
                  Icon: NotePencil,
                  run: () => actions.onEditDescription(chapter.id),
                },
                ...(chapter.description
                  ? [{ text: t.removeDescription, Icon: Note, run: () => actions.onRemoveDescription(chapter.id) }]
                  : []),
              ]}
              lead={
                withoutScenes ? undefined : <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={`${scenesId}-${chapter.id}`}
                  aria-label={fill(t.scenesOf, { title: chapterTitle(chapter) })}
                  onClick={() => onViewChange((v) => toggle(v, chapter.id))}
                  className="inline-flex h-9 w-6 shrink-0 items-center justify-center rounded-control text-text-muted hover:bg-sheet active:bg-divider"
                >
                  {open ? <CaretDown aria-hidden="true" size={14} /> : <CaretRight aria-hidden="true" size={14} />}
                </button>
              }
              label={
                <h2 className="min-w-0 flex-1 text-sm font-semibold">
                  <button
                    type="button"
                    data-row-main
                    aria-current={current ? "true" : undefined}
                    onClick={() => actions.onShowChapter(chapter.id)}
                    onDoubleClick={() => actions.onEdit(chapter.id)}
                    className="flex min-h-9 w-full items-center justify-between gap-2 rounded-control px-2 text-left break-words hover:bg-sheet active:bg-divider aria-[current=true]:bg-selected aria-[current=true]:underline aria-[current=true]:underline-offset-4"
                  >
                    <span className="min-w-0 break-words">
                      <ChapterName shown={names.get(chapter.id)!} spoken={chapterTitle(chapter)} />
                    </span>
                    {withoutScenes && (
                      <span className="shrink-0 font-normal text-text-muted">
                        <span aria-hidden="true">{chapterWordCount}</span>
                        <span className="sr-only">{chapterWordCount === 1 ? dict.wordsOne : fill(dict.wordsOther, { n: chapterWordCount })}</span>
                      </span>
                    )}
                  </button>
                </h2>
              }
            >
              <div className="pl-3">
                {/* Fuera de lo que se contrae: con el ojo abierto se ve aunque el capítulo esté contraído. */}
                {view.descriptions && chapter.description && (
                  <p className="px-2 py-1 text-sm break-words whitespace-pre-line">{chapter.description}</p>
                )}
                {!withoutScenes && <div id={`${scenesId}-${chapter.id}`} hidden={!open}>
                  {chapter.scenes.length === 0 && <p className="px-2 py-1 text-sm text-text-muted">{t.emptyChapter}</p>}
                  <SortableList
                    kind="scene"
                    dict={t}
                    onMove={actions.onMove}
                    items={chapter.scenes.map((s) => ({ id: s.id, title: sceneTitle(s) }))}
                  >
                    {chapter.scenes.map((scene) => (
                      <SortableRow
                        key={scene.id}
                        id={scene.id}
                        kind="scene"
                        title={sceneTitle(scene)}
                        storedTitle={scene.title}
                        draftTitle={typed(scene.id)}
                        ids={sceneIds}
                        editing={editingId === scene.id}
                        dict={t}
                        actions={actions}
                        label={
                          <button
                            type="button"
                            data-row-main
                            aria-current={scene.id === openId ? "true" : undefined}
                            onClick={() => actions.onSelect(scene.id)}
                            className="flex min-h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-control px-2 text-left text-sm hover:bg-sheet active:bg-divider aria-[current=true]:bg-selected aria-[current=true]:font-semibold aria-[current=true]:underline aria-[current=true]:underline-offset-4"
                          >
                            <span className="min-w-0 break-words">{sceneTitle(scene)}</span>
                            <span className="shrink-0 text-text-muted">
                              <span aria-hidden="true">{words(scene)}</span>
                              <span className="sr-only">{words(scene) === 1 ? dict.wordsOne : fill(dict.wordsOther, { n: words(scene) })}</span>
                            </span>
                          </button>
                        }
                      />
                    ))}
                  </SortableList>
                  <button
                    type="button"
                    onClick={() => actions.onCreateScene(chapter.id)}
                    className="flex min-h-9 items-center gap-1.5 rounded-control px-2 text-sm text-accent hover:bg-sheet active:bg-divider"
                  >
                    <Plus aria-hidden="true" size={16} />
                    {t.newScene}
                  </button>
                </div>}
              </div>
            </SortableRow>
          );
        })}
      </SortableList>
      <Button variant="secondary" onClick={actions.onCreateChapter}>
        {t.newChapter}
      </Button>
    </nav>
  );
}
