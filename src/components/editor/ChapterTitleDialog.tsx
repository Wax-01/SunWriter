"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { OutlineChapter } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { Modal } from "../Modal";
import { TextField } from "../TextField";

export type TitleChanges = { title: string; numbered: boolean };

type Props = {
  chapter: OutlineChapter;
  dict: Dictionary["chapterDialogs"];
  onSave: (changes: TitleChanges) => void;
  onCancel: () => void;
};

/** Lo propio de un capítulo: su título y si lleva número. El formato es del libro (`TitleFormatDialog`). */
export function ChapterTitleDialog({ chapter, dict: t, onSave, onCancel }: Props) {
  const [title, setTitle] = useState(chapter.title);
  const [numbered, setNumbered] = useState(chapter.numbered);

  return (
    <Modal title={t.titleDialogTitle} onCancel={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ title: title.trim(), numbered });
        }}
      >
        <TextField name="title" label={t.titleLabel} maxLength={200} autoFocus value={title} onChange={(event) => setTitle(event.target.value)} />
        <label className="flex min-h-9 items-center gap-2 text-base">
          <input type="checkbox" checked={!numbered} onChange={(event) => setNumbered(!event.target.checked)} />
          {t.unnumbered}
        </label>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onCancel}>
            {t.cancel}
          </Button>
          <Button type="submit">{t.save}</Button>
        </div>
      </form>
    </Modal>
  );
}
