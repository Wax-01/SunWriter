"use client";

// La plantilla de un grupo o de un tipo: sus campos. Lo guardado llega de fuera (`template`); aquí vive el borrador.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import type { ApiResult } from "@/lib/api/client";
import { basicMatches, classifyNames, splitNames } from "@/lib/entities/paste-fields";
import type { GroupUsage, Template, TemplateField, TemplateFieldInput } from "@/lib/entities/client";
import { fieldName, templateText, type BuiltinNames } from "@/lib/entities/groups";
import {
  addField, addFields, changeField, isDirty, MAX_FIELDS, MAX_LABEL, moveField, rebaseTemplate, removedKeys, removeField,
  saveTemplateDraft, toDraft, typedLabel, validate, type DraftField,
} from "@/lib/entities/template-draft";
import { Button } from "../Button";
import { copyText } from "../clipboard";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { useLeaveWarning } from "../leave-guard";
import { SelectField } from "../SelectField";
import { TextField } from "../TextField";
import { PasteFields } from "./PasteFields";

type Props = {
  template: Template;
  /** Nombre accesible del formulario. */
  label: string;
  /** Vuelve a leer lo guardado, para resolver un conflicto. */
  read: () => Promise<ApiResult<Template>>;
  save: (patch: { baseVersion: number; fields: TemplateFieldInput[] }) => Promise<ApiResult<Template>>;
  /** Lo guardado cambió, o pudo cambiar: hay que volver a pedirlo. */
  onSaved: () => void;
  /** En cuántas fichas tiene texto cada campo, para avisar antes de quitarlo. */
  usage: () => Promise<ApiResult<GroupUsage>>;
  /** Los nombres que la ficha ya muestra, para avisar si se repiten. */
  reserved: string[];
  names: BuiltinNames;
  dict: Dictionary["templates"];
  errors: Dictionary["errors"];
};
type Draft = { base: Template; fields: DraftField[] };
/** El cuadro de pegar. `commas: false`: lo que quedó tiene comas que son parte del nombre. */
type Paste = { text: string; commas: boolean };
type Message = { kind: "error" | "success" | "info"; text: string };

const fresh = (template: Template): Draft => ({ base: template, fields: toDraft(template) });

export function TemplateEditor({ template, label, read, save, onSaved, usage, reserved, names, dict, errors }: Props) {
  const [draft, setDraft] = useState<Draft>(() => fresh(template));
  const [seen, setSeen] = useState(template);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  /** Los errores de los nombres se enseñan desde el primer intento de guardar. */
  const [tried, setTried] = useState(false);
  /** `null`: el cuadro está cerrado. */
  const [paste, setPaste] = useState<Paste | null>(null);
  /** Campos con texto que se van a quitar: hay que confirmarlo. */
  const [removing, setRemoving] = useState<{ key: string; name: string; count: number }[] | null>(null);
  const added = useRef(0);
  /** Lo que debe recibir el foco tras el siguiente cambio de la lista (`data-focus`). */
  const focusNext = useRef<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const { base, fields } = draft;
  const dirty = isDirty(base, fields);
  const pasteOpen = paste !== null;
  const pastePending = Boolean(paste?.text.trim());
  useLeaveWarning(dirty || pastePending);

  /** Al guardar con nombres todavía en el cuadro, se dice que esos no entraron. */
  function withPending(next: Message): Message {
    return pastePending ? { kind: "info", text: `${next.text} ${dict.pastePending}` } : next;
  }

  /** La versión que guardó otro, con lo cambiado aquí aplicado encima. */
  function merge(current: Draft, saved: Template) {
    const merged = rebaseTemplate(current.base, current.fields, saved);
    const lost = merged.lost.map((field) => fieldName(field, names));
    const lostText = lost.length > 0 ? ` ${fill(dict.lost, { fields: lost.join(", ") })}` : "";
    setDraft({ base: saved, fields: merged.fields });
    if (isDirty(saved, merged.fields) || lost.length > 0) setMessage(withPending({ kind: "info", text: dict.conflict + lostText }));
    else if (pastePending) setMessage({ kind: "info", text: dict.pastePending });
  }

  // Lo guardado cambió por fuera (otra pestaña, o el nombre de este grupo, que comparte versión).
  if (seen !== template) {
    setSeen(template);
    if (!saving && template.version >= base.version) {
      if (!dirty) setDraft(fresh(template));
      else if (!isDirty(base, toDraft(template))) setDraft({ base: template, fields });
      else if (template.version > base.version) merge(draft, template);
    }
  }

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setRemoving(null);
    },
    [],
  );

  useEffect(() => {
    for (const target of focusNext.current) {
      const element = form.current?.querySelector<HTMLElement>(`[data-focus="${target}"], [name="${target}"]`);
      if (element && !(element as HTMLButtonElement).disabled) {
        element.focus();
        break;
      }
    }
    focusNext.current = [];
  }, [draft, pasteOpen]);

  const invalid = tried ? validate(base, fields, names) : {};
  const named = fields.map((field) => ({ label: fieldName(field, names) ?? "" }));
  const pasted = paste ? classifyNames(splitNames(paste.text, paste), named) : null;

  const focusPaste = () => form.current?.querySelector<HTMLElement>('[name="paste"]')?.focus();

  function addPasted() {
    if (!pasted) return;
    const { accepted, rejected } = pasted;
    if (accepted.length === 0) {
      focusPaste();
      return setMessage({ kind: "info", text: rejected.length > 0 ? dict.pasteNone : dict.pasteEmpty });
    }
    const rows = accepted.map((name) => ({ id: `new-${++added.current}`, label: name }));
    const left = rejected.map((r) => r.name);
    change(addFields(fields, rows), left.length > 0 ? "paste" : `label-${rows[0].id}`);
    setPaste(left.length > 0 ? { text: left.join("\n"), commas: !left.some((name) => name.includes(",")) } : null);
    const basic = basicMatches(accepted, reserved);
    const text = [
      accepted.length === 1 ? dict.pasteAddedOne : fill(dict.pasteAddedOther, { n: accepted.length }),
      left.length > 0 ? dict.pasteLeft : "",
      basic.length > 0 ? fill(dict.pasteBasic, { fields: basic.join(", ") }) : "",
    ].filter(Boolean).join(" ");
    setMessage({ kind: left.length > 0 || basic.length > 0 ? "info" : "success", text });
  }

  function change(next: DraftField[], ...focus: string[]) {
    focusNext.current = focus;
    setMessage(null);
    setDraft({ base, fields: next });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setMessage(null);
    setTried(true);
    const problems = validate(base, fields, names);
    const first = fields.find((f) => problems[f.id]);
    if (first) return (form.current?.elements.namedItem(`label-${first.id}`) as HTMLInputElement | null)?.focus();
    if (!dirty) return setMessage(withPending({ kind: "info", text: dict.nothingToSave }));

    const removed = removedKeys(base, fields);
    if (removed.length > 0) {
      const restoreFocus = keepFocus();
      setSaving(true);
      const found = await usage();
      setSaving(false);
      restoreFocus();
      // Sin saber cuántas fichas tienen texto no se quita nada.
      if (!found.ok) return setMessage({ kind: "error", text: translateEntityError(errors, found.error) });
      const withText = base.fields
        .filter((f) => removed.includes(f.key) && found.data.fields[f.key] > 0)
        .map((f) => ({ key: f.key, name: fieldName(f, names) ?? "", count: found.data.fields[f.key] }));
      if (withText.length > 0) return setRemoving(withText);
    }
    // Tras consultar el uso, el botón aún está deshabilitado y el foco en `body`: se le dice a cuál volver.
    await send(form.current?.querySelector<HTMLElement>('[type="submit"]'));
  }

  async function send(focusBack?: HTMLElement | null) {
    const restoreFocus = keepFocus(focusBack ?? undefined);
    setSaving(true);
    const result = await saveTemplateDraft({ read, save }, base.version, fields);
    setSaving(false);
    restoreFocus();
    if (result.kind === "error") {
      onSaved();
      return setMessage({ kind: "error", text: translateEntityError(errors, result.error) });
    }
    setTried(false);
    if (result.kind === "conflict") merge({ base, fields }, result.template);
    else {
      setDraft(fresh(result.template));
      setMessage(withPending({ kind: "success", text: dict.saved }));
    }
    onSaved();
  }

  async function copy() {
    const copied = await copyText(templateText(fields, names));
    setMessage(copied ? { kind: "success", text: dict.textCopied } : { kind: "error", text: dict.copyTextFailed });
  }

  return (
    <>
      <form ref={form} onSubmit={onSubmit} noValidate aria-label={label} className="flex flex-col gap-4">
        {fields.length === 0 && <p className="text-text-muted">{dict.empty}</p>}
        <ol className="flex flex-col gap-3">
          {fields.map((field, index) => {
            const n = index + 1;
            const error = invalid[field.id];
            return (
              <li key={field.id} className="flex flex-col gap-3 rounded-control border border-divider bg-sheet p-3">
                <TextField
                  name={`label-${field.id}`}
                  label={fill(dict.fieldName, { n })}
                  value={fieldName(field, names) ?? ""}
                  maxLength={MAX_LABEL}
                  autoComplete="off"
                  readOnly={saving}
                  error={error ? dict[error] : undefined}
                  onChange={(event) =>
                    change(changeField(fields, field.id, { label: typedLabel(base, field, event.target.value, names) }))
                  }
                />
                <SelectField
                  label={fill(dict.fieldType, { n })}
                  value={field.type}
                  disabled={saving}
                  onChange={(event) => change(changeField(fields, field.id, { type: event.target.value as TemplateField["type"] }))}
                >
                  <option value="text">{dict.text}</option>
                  <option value="long_text">{dict.longText}</option>
                </SelectField>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    data-focus={`up-${field.id}`}
                    aria-label={fill(dict.upNamed, { n })}
                    disabled={saving || index === 0}
                    onClick={() => change(moveField(fields, field.id, -1), `up-${field.id}`, `down-${field.id}`)}
                  >
                    {dict.up}
                  </Button>
                  <Button
                    variant="secondary"
                    data-focus={`down-${field.id}`}
                    aria-label={fill(dict.downNamed, { n })}
                    disabled={saving || index === fields.length - 1}
                    onClick={() => change(moveField(fields, field.id, 1), `down-${field.id}`, `up-${field.id}`)}
                  >
                    {dict.down}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={fill(dict.removeNamed, { n })}
                    disabled={saving}
                    onClick={() => {
                      const neighbor = fields[index + 1] ?? fields[index - 1];
                      change(removeField(fields, field.id), neighbor ? `label-${neighbor.id}` : "add");
                    }}
                  >
                    {dict.remove}
                  </Button>
                </div>
              </li>
            );
          })}
        </ol>
        {fields.length >= MAX_FIELDS && <p className="text-sm text-text-muted">{dict.limit}</p>}
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            data-focus="add"
            disabled={saving || fields.length >= MAX_FIELDS}
            onClick={() => {
              const id = `new-${++added.current}`;
              change(addField(fields, id), `label-${id}`);
            }}
          >
            {dict.add}
          </Button>
          <Button
            variant="secondary"
            data-focus="paste-open"
            disabled={saving || (!pasteOpen && fields.length >= MAX_FIELDS)}
            onClick={() => {
              if (pasteOpen) return focusPaste();
              focusNext.current = ["paste"];
              setMessage(null);
              setPaste({ text: "", commas: true });
            }}
          >
            {dict.pasteOpen}
          </Button>
          <Button variant="secondary" disabled={fields.length === 0} onClick={() => void copy()}>
            {dict.copyText}
          </Button>
          <Button type="submit" loading={saving} loadingLabel={dict.saving}>
            {dict.save}
          </Button>
        </div>
        {paste && pasted && (
          <PasteFields
            dict={dict}
            text={paste.text}
            result={pasted}
            basicNames={reserved}
            saving={saving}
            onChange={(text, replaced) => {
              setMessage(null);
              // Al vaciar el cuadro o sustituir todo lo que tenía, las comas vuelven a separar.
              setPaste({ text, commas: paste.commas || replaced || !text.trim() });
            }}
            onAdd={addPasted}
            onCancel={() => {
              focusNext.current = ["paste-open", `label-${fields.at(-1)?.id}`];
              setMessage(null);
              setPaste(null);
            }}
          />
        )}
        <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>
      </form>
      <ConfirmDialog
        open={removing !== null}
        title={dict.usageTitle}
        confirmLabel={dict.usageConfirm}
        cancelLabel={dict.cancel}
        onCancel={() => {
          setRemoving(null);
          keepFocus(form.current?.querySelector<HTMLElement>('[type="submit"]'))();
        }}
        onConfirm={() => {
          setRemoving(null);
          // El botón del diálogo ya no estará al terminar: el foco vuelve al de guardar.
          void send(form.current?.querySelector<HTMLElement>('[type="submit"]'));
        }}
      >
        <ul className="flex flex-col gap-1 font-medium">
          {removing?.map(({ key, name, count }) => (
            <li key={key} className="break-words">
              {fill(count === 1 ? dict.usageOne : dict.usageOther, { field: name, n: count })}
            </li>
          ))}
        </ul>
        <p className="mt-2">{dict.usageBody}</p>
      </ConfirmDialog>
    </>
  );
}
