"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { TITLE_ALIGNS } from "@/lib/editor/chapter-label";
import type { TitleStyle } from "@/lib/manuscript/client";
import { SHEET_FONT_SIZES, SHEET_FONTS } from "@/server/preferences/schemas";
import { Button } from "../Button";
import { Modal } from "../Modal";
import { SelectField } from "../SelectField";

type Props = {
  /** El formato que tiene ahora el libro. */
  current: TitleStyle;
  dict: Dictionary["chapterDialogs"];
  /** Los nombres de las letras y los tamaños de la hoja. */
  names: Pick<Dictionary["editor"], "fonts" | "sizes">;
  onSave: (style: TitleStyle) => void;
  onCancel: () => void;
};

/** Letra, tamaño y alineación de los títulos de capítulo de todo el libro. */
export function TitleFormatDialog({ current, dict: t, names, onSave, onCancel }: Props) {
  const [style, setStyle] = useState(current);
  /** El valor vacío es «Predeterminado»: se ve y se exporta como hasta ahora. */
  const pick = <K extends keyof TitleStyle>(key: K, value: string) =>
    setStyle((s) => ({ ...s, [key]: (value || null) as TitleStyle[K] }));

  return (
    <Modal title={t.titleFormat} onCancel={onCancel}>
      <form
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(style);
        }}
      >
        <p className="text-base text-text-muted">{t.titleFormatHint}</p>
        <SelectField label={t.fontLabel} autoFocus value={style.titleFont ?? ""} onChange={(event) => pick("titleFont", event.target.value)}>
          <option value="">{t.byDefault}</option>
          {SHEET_FONTS.map((value) => (
            <option key={value} value={value}>{names.fonts[value]}</option>
          ))}
        </SelectField>
        <SelectField label={t.sizeLabel} value={style.titleSize ?? ""} onChange={(event) => pick("titleSize", event.target.value)}>
          <option value="">{t.byDefault}</option>
          {SHEET_FONT_SIZES.map((value) => (
            <option key={value} value={value}>{names.sizes[value]}</option>
          ))}
        </SelectField>
        <SelectField label={t.alignLabel} value={style.titleAlign ?? ""} onChange={(event) => pick("titleAlign", event.target.value)}>
          <option value="">{t.byDefault}</option>
          {TITLE_ALIGNS.map((value) => (
            <option key={value} value={value}>{t.align[value]}</option>
          ))}
        </SelectField>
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
