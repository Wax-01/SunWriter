// La vista mientras no haya otras: los capítulos en orden de lectura, solo para leer.
import type { ReactNode } from "react";
import { chapterLabels, chapterWords, spokenNumbering } from "@/lib/editor/chapter-label";
import { groupName } from "@/lib/entities/groups";
import { cardsByGroup } from "@/lib/outline/cards";
import type { OutlineChapter } from "@/lib/outline/client";
import { ChapterName } from "../ChapterName";
import type { OutlineViewProps } from "./views";

export function ListView({ outline, dict }: OutlineViewProps) {
  const t = dict.outline;
  const words = chapterWords(dict.editor.structure);
  const { chapterNumbering } = outline.project;
  const shown = chapterLabels(outline.chapters, chapterNumbering, words);
  const spoken = chapterLabels(outline.chapters, spokenNumbering(chapterNumbering), words);

  if (outline.chapters.length === 0) return <p className="text-text-muted">{t.empty}</p>;
  return (
    <ol aria-label={t.chaptersLabel} className="divide-y divide-divider rounded-sheet border border-divider bg-sheet">
      {outline.chapters.map((chapter) => (
        <li key={chapter.id} className="flex flex-col gap-3 px-4 py-4">
          <h2 className="text-lg font-semibold break-words">
            <ChapterName shown={shown.get(chapter.id)!} spoken={spoken.get(chapter.id)!} />
          </h2>
          <Details chapter={chapter} outline={outline} dict={dict} />
        </li>
      ))}
    </ol>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm font-medium break-words text-text-muted">{label}</dt>
      <dd className="break-words whitespace-pre-line">{children}</dd>
    </div>
  );
}

function Details({ chapter, outline, dict }: { chapter: OutlineChapter } & Pick<OutlineViewProps, "outline" | "dict">) {
  const t = dict.outline;
  const sections = (ids: string[]) => cardsByGroup(ids, outline.entities, outline.groups);
  const cards = (label: string, ids: string[]) => {
    const groups = sections(ids);
    return (
      groups.length > 0 && (
        <Field label={label}>
          <ul>
            {groups.map(({ group, entities }) => (
              <li key={group.id}>
                <span className="font-medium">{groupName(group, dict.entities)}:</span>{" "}
                {entities.map((e) => e.name).join(", ")}
              </li>
            ))}
          </ul>
        </Field>
      )
    );
  };
  const columns = outline.columns.filter((c) => chapter.values[c.key]);
  const scenes = outline.project.withoutScenes ? [] : chapter.scenes;
  const empty =
    !chapter.description && !chapter.storyDate && columns.length === 0 && scenes.length === 0 &&
    sections([...chapter.plannedEntityIds, ...chapter.mentionedEntityIds]).length === 0;

  if (empty) return <p className="text-sm text-text-muted">{t.nothing}</p>;
  return (
    <dl className="flex flex-col gap-3">
      {chapter.description && <Field label={t.description}>{chapter.description}</Field>}
      {chapter.storyDate && <Field label={t.storyDate}>{chapter.storyDate}</Field>}
      {cards(t.planned, chapter.plannedEntityIds)}
      {cards(t.mentioned, chapter.mentionedEntityIds)}
      {columns.map((column) => (
        <Field key={column.key} label={column.label}>
          {chapter.values[column.key]}
        </Field>
      ))}
      {scenes.length > 0 && (
        <Field label={t.scenes}>
          <ol className="flex flex-col gap-1">
            {scenes.map((scene) => (
              <li key={scene.id}>
                <span className="font-medium">{scene.title || dict.editor.structure.untitledScene}:</span>{" "}
                <span className={scene.synopsis ? "" : "text-text-muted"}>{scene.synopsis || t.noSynopsis}</span>
              </li>
            ))}
          </ol>
        </Field>
      )}
    </dl>
  );
}
