import { useEffect, useRef } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { basicMatches, type PasteRejection, type PasteResult } from "@/lib/entities/paste-fields";
import { MAX_LABEL } from "@/lib/entities/template-draft";
import { Button } from "../Button";
import { TextArea } from "../TextArea";

/** Con una lista muy larga se enseñan estos rechazados; todos siguen en el cuadro. */
const SHOWN_REJECTED = 20;
/** Lo que se enseña de un nombre que pasa del máximo (un párrafo pegado entero); en el cuadro sigue completo. */
const SHOWN_LENGTH = 60;

type Props = {
  dict: Dictionary["templates"];
  text: string;
  result: PasteResult;
  /** Los campos que la ficha ya trae. */
  basicNames: string[];
  saving: boolean;
  /** `replaced`: se sustituyó todo el texto de una vez (seleccionar todo y pegar o escribir). */
  onChange: (text: string, replaced: boolean) => void;
  onAdd: () => void;
  onCancel: () => void;
};

/** El cuadro para pegar nombres, con la vista previa de lo que se leyó. */
export function PasteFields({ dict, text, result, basicNames, saving, onChange, onAdd, onCancel }: Props) {
  const { accepted, rejected } = result;
  const basic = basicMatches(accepted, basicNames);
  const box = useRef<HTMLDivElement>(null);
  const replaced = useRef(false);
  // La selección solo se conoce antes del cambio. Se escucha el evento nativo: el onBeforeInput de React no salta al pegar.
  useEffect(() => {
    const element = box.current;
    const listener = (event: Event) => {
      const { value, selectionStart, selectionEnd } = event.target as HTMLTextAreaElement;
      replaced.current = value !== "" && selectionStart === 0 && selectionEnd === value.length;
    };
    element?.addEventListener("beforeinput", listener);
    return () => element?.removeEventListener("beforeinput", listener);
  }, []);
  const read = accepted.length + rejected.length;
  const count = (n: number, one: string, other: string) => (n === 0 ? "" : n === 1 ? one : fill(other, { n }));
  const summary = !text.trim()
    ? ""
    : [
        count(read, dict.pasteReadOne, dict.pasteReadOther) || dict.pasteReadNone,
        count(accepted.length, dict.pasteOkOne, dict.pasteOkOther),
        count(rejected.length, dict.pasteNoOne, dict.pasteNoOther),
      ].filter(Boolean).join(" ");
  const reasons: Record<PasteRejection, string> = {
    tooLong: dict.pasteTooLong,
    duplicate: dict.pasteDuplicate,
    limit: dict.pasteOverLimit,
  };

  return (
    <div ref={box} className="flex flex-col gap-3 rounded-control border border-divider bg-sheet p-3">
      <TextArea
        name="paste"
        label={dict.pasteLabel}
        hint={dict.pasteHint}
        value={text}
        readOnly={saving}
        className="max-h-80"
        onChange={(event) => {
          onChange(event.target.value, replaced.current);
          replaced.current = false;
        }}
      />
      {/* Solo se anuncia el resumen: las listas cambian con cada tecla. */}
      <div aria-live="polite" className="flex flex-col gap-1 text-sm">
        <p className="font-medium">{summary}</p>
        {basic.length > 0 && <p>{fill(dict.pasteBasicPreview, { fields: basic.join(", ") })}</p>}
      </div>
      {accepted.length > 0 && (
        <div className="flex flex-col gap-1">
          <h2 className="text-sm text-text-muted">{dict.pasteOkTitle}</h2>
          <ul className="flex flex-wrap gap-1.5 text-sm">
            {accepted.map((name) => (
              <li key={name} className="max-w-full rounded-control border border-divider px-2 py-0.5 break-words">{name}</li>
            ))}
          </ul>
        </div>
      )}
      {rejected.length > 0 && (
        <div className="flex flex-col gap-1">
          <h2 className="text-sm text-text-muted">{dict.pasteNoTitle}</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {rejected.slice(0, SHOWN_REJECTED).map(({ name, reason }, index) => (
              <li key={index} className="break-words">
                <span className="font-medium">{name.length > MAX_LABEL ? `${name.slice(0, SHOWN_LENGTH)}…` : name}</span>: {reasons[reason]}
              </li>
            ))}
          </ul>
          {rejected.length > SHOWN_REJECTED && (
            <p className="text-sm text-text-muted">{fill(dict.pasteMore, { n: rejected.length - SHOWN_REJECTED })}</p>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={saving} onClick={onAdd}>
          {dict.pasteAdd}
        </Button>
        <Button variant="secondary" disabled={saving} onClick={onCancel}>
          {dict.pasteCancel}
        </Button>
      </div>
    </div>
  );
}
