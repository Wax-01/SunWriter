"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { Button } from "../Button";
import { Modal } from "../Modal";
import { TextArea } from "../TextArea";

type Props = {
  /** El nombre del capítulo, para el título de la ventana. */
  name: string;
  description: string;
  dict: Dictionary["chapterDialogs"];
  onSave: (description: string) => void;
  onCancel: () => void;
};

/** Añadir y editar. Borrarla se pide desde el menú del capítulo, con su confirmación. */
export function ChapterDescriptionDialog({ name, description, dict: t, onSave, onCancel }: Props) {
  const [value, setValue] = useState(description);
  return (
    <Modal title={fill(t.descriptionTitle, { title: name })} onCancel={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(value.trim());
        }}
      >
        <TextArea
          name="description"
          label={t.descriptionField}
          hint={t.descriptionHint}
          maxLength={2000}
          autoFocus
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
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
