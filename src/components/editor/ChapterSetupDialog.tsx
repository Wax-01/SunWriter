"use client";

import { useId, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { CHAPTER_NUMBERINGS, chapterLabel, type ChapterNumbering } from "@/lib/editor/chapter-label";
import type { ChapterSetup } from "@/lib/library/new-chapter";
import { Button } from "../Button";
import { Modal } from "../Modal";
import { TextArea } from "../TextArea";
import { TextField } from "../TextField";

type Props = {
  /** Es el primer capítulo del libro y todavía no se eligió cómo nombrarlos. */
  askNumbering: boolean;
  askDescription: boolean;
  dict: Dictionary["chapterDialogs"];
  /** El capítulo se crea siempre, se cierre como se cierre. */
  onDone: (setup: ChapterSetup) => void;
};

// Se pide al crear un capítulo. Solo se cierra con sus botones, para no saltárselo sin querer (ADR 0022).
export function ChapterSetupDialog({ askNumbering, askDescription, dict: t, onDone }: Props) {
  const [numbering, setNumbering] = useState<ChapterNumbering>("arabic");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dontAskAgain, setDontAskAgain] = useState(false);

  const helpId = useId();
  const numbered = askNumbering && numbering !== "none";
  /** El campo del título: con «Título propio» y siempre que se pide la descripción. */
  const showTitle = askDescription || (askNumbering && numbering === "none");
  // El ejemplo se escribe como saldrá: con arábigos o romanos según lo elegido.
  const example = chapterLabel({ title: t.exampleTitle, number: 1 }, numbering, { numbered: "", untitled: "" });

  const done = (create: boolean) =>
    onDone({
      // Al cerrar sin elegir quedan los arábigos, y ya no se vuelve a preguntar.
      numbering: askNumbering ? (create ? numbering : "arabic") : undefined,
      // Sin definir si no hubo campo: entonces se abre el de la estructura.
      title: showTitle ? (create ? title.trim() : "") : undefined,
      description: create ? description.trim() : "",
      dontAskAgain,
    });

  return (
    <Modal title={askNumbering ? t.setupFirstTitle : t.setupTitle}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          done(true);
        }}
      >
        {askNumbering && (
          <fieldset className="flex flex-col gap-1" aria-describedby={numbered ? helpId : undefined}>
            <legend className="text-base font-medium">{t.numberingLabel}</legend>
            <p className="text-sm text-text-muted">{t.numberingHint}</p>
            {CHAPTER_NUMBERINGS.map((value) => (
              <label key={value} className="flex min-h-9 items-center gap-2 text-base">
                <input type="radio" name="numbering" checked={numbering === value} onChange={() => setNumbering(value)} />
                {t.numbering[value]}
              </label>
            ))}
            {numbered && (
              <p id={helpId} className="text-sm text-text-muted">
                {fill(t.numberedHelp, { example })}
              </p>
            )}
          </fieldset>
        )}
        {showTitle && (
          <TextField name="title" label={t.newTitleLabel} maxLength={200} value={title} onChange={(event) => setTitle(event.target.value)} />
        )}
        {askDescription && (
          <>
            <TextArea
              name="description"
              label={t.descriptionLabel}
              hint={t.descriptionHint}
              maxLength={2000}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
            <label className="flex min-h-9 items-center gap-2 text-sm">
              <input type="checkbox" checked={dontAskAgain} onChange={(event) => setDontAskAgain(event.target.checked)} />
              {t.dontAskAgain}
            </label>
          </>
        )}
        <p className="text-sm text-text-muted">
          {!askNumbering ? t.closeHintFields : showTitle ? t.closeHintNumberingFields : t.closeHintNumbering}
        </p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => done(false)}>
            {t.close}
          </Button>
          <Button type="submit">{t.create}</Button>
        </div>
      </form>
    </Modal>
  );
}
