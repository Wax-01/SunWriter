"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { ApiError } from "@/i18n/auth-errors";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import { basicMatches, classifyNames, splitNames } from "@/lib/entities/paste-fields";
import { entityEditApi, type EntityKind, type Template, type TemplateField } from "@/lib/entities/client";
import {
  addField, addFields, changeField, isDirty, MAX_FIELDS, MAX_LABEL, moveField, rebaseTemplate, removeField, saveTemplateDraft, toDraft,
  validate, type DraftField,
} from "@/lib/entities/template-draft";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { useLeaveWarning } from "../leave-guard";
import { TextField } from "../TextField";
import { PageSkeleton } from "./PageSkeleton";
import { PasteFields } from "./PasteFields";

type Props = { kind: EntityKind; dict: Dictionary["templates"]; errors: Dictionary["errors"]; basicNames: string[] };
type Draft = { base: Template; fields: DraftField[] };
/** El cuadro de pegar. `commas: false`: lo que quedó tiene comas que son parte del nombre. */
type Paste = { text: string; commas: boolean };
type Message = { kind: "error" | "success" | "info"; text: string };

export function TemplateEditor({ kind, dict, errors, basicNames }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [again, setAgain] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  /** Los errores de los nombres se enseñan desde el primer intento de guardar. */
  const [tried, setTried] = useState(false);
  /** `null`: el cuadro está cerrado. */
  const [paste, setPaste] = useState<Paste | null>(null);
  const busy = useRef(false);
  const added = useRef(0);
  /** Lo que debe recibir el foco tras el siguiente cambio de la lista (`data-focus`). */
  const focusNext = useRef<string[]>([]);
  const form = useRef<HTMLFormElement>(null);
  const typeId = useId();
  const dirty = draft !== null && isDirty(draft.base, draft.fields);
  const pasteOpen = paste !== null;
  const pastePending = Boolean(paste?.text.trim());
  useLeaveWarning(dirty || pastePending);

  /** La versión que guardó otro, con lo cambiado aquí aplicado encima. */
  function merge(current: Draft, saved: Template) {
    const { fields, lost } = rebaseTemplate(current.base, current.fields, saved);
    const lostText = lost.length > 0 ? ` ${fill(dict.lost, { fields: lost.join(", ") })}` : "";
    setDraft({ base: saved, fields });
    if (isDirty(saved, fields) || lost.length > 0) setMessage(withPending({ kind: "info", text: dict.conflict + lostText }));
    else if (pastePending) setMessage({ kind: "info", text: dict.pastePending });
  }

  /** Al guardar con nombres todavía en el cuadro, se dice que esos no entraron. */
  function withPending(next: Message): Message {
    return pastePending ? { kind: "info", text: `${next.text} ${dict.pastePending}` } : next;
  }
  const mergeNow = useRef(merge);
  const draftNow = useRef(draft);
  useLayoutEffect(() => {
    mergeNow.current = merge;
    draftNow.current = draft;
  });

  useEffect(() => {
    let late = false;
    async function load() {
      const result = await entityEditApi.getTemplate(kind);
      if (late || busy.current) return;
      if (!result.ok) return setLoadError(result.error);
      setLoadError(null);
      const saved = result.data;
      const current = draftNow.current;
      if (!current || !isDirty(current.base, current.fields)) setDraft({ base: saved, fields: toDraft(saved) });
      else if (saved.version > current.base.version) mergeNow.current(current, saved);
    }
    const onVisible = () => document.visibilityState === "visible" && void load();
    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      late = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [kind, again]);

  useLayoutEffect(() => () => setMessage(null), []);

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

  if (!draft) {
    if (!loadError) return <PageSkeleton label={dict.loading} />;
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{translateEntityError(errors, loadError)}</p>
        <Button
          variant="secondary"
          onClick={() => {
            setLoadError(null);
            setAgain((n) => n + 1);
          }}
        >
          {dict.retry}
        </Button>
      </div>
    );
  }

  const { base, fields } = draft;
  const invalid = tried ? validate(fields) : {};
  const pasted = paste ? classifyNames(splitNames(paste.text, paste), fields) : null;

  const focusPaste = () => form.current?.querySelector<HTMLElement>('[name="paste"]')?.focus();

  function addPasted() {
    if (!pasted) return;
    const { accepted, rejected } = pasted;
    if (accepted.length === 0) {
      focusPaste();
      return setMessage({ kind: "info", text: rejected.length > 0 ? dict.pasteNone : dict.pasteEmpty });
    }
    const rows = accepted.map((label) => ({ id: `new-${++added.current}`, label }));
    const left = rejected.map((r) => r.name);
    change(addFields(fields, rows), left.length > 0 ? "paste" : `label-${rows[0].id}`);
    setPaste(left.length > 0 ? { text: left.join("\n"), commas: !left.some((name) => name.includes(",")) } : null);
    const basic = basicMatches(accepted, basicNames);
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
    const first = fields.find((f) => validate(fields)[f.id]);
    if (first) return (form.current?.elements.namedItem(`label-${first.id}`) as HTMLInputElement | null)?.focus();
    if (!dirty) return setMessage(withPending({ kind: "info", text: dict.nothingToSave }));
    const restoreFocus = keepFocus();
    busy.current = true;
    setSaving(true);
    const result = await saveTemplateDraft(entityEditApi, kind, base.version, fields);
    busy.current = false;
    setSaving(false);
    restoreFocus();
    if (result.kind === "error") return setMessage({ kind: "error", text: translateEntityError(errors, result.error) });
    setTried(false);
    if (result.kind === "conflict") return merge({ base, fields }, result.template);
    setDraft({ base: result.template, fields: toDraft(result.template) });
    setMessage(withPending({ kind: "success", text: dict.saved }));
  }

  return (
    <form ref={form} onSubmit={onSubmit} noValidate aria-label={kind === "character" ? dict.titleCharacter : dict.titlePlace} className="flex flex-col gap-4">
      <p className="text-sm text-text-muted">{dict.typesHelp}</p>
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
                value={field.label}
                maxLength={MAX_LABEL}
                autoComplete="off"
                readOnly={saving}
                error={error ? dict[error] : undefined}
                onChange={(event) => change(changeField(fields, field.id, { label: event.target.value }))}
              />
              <div className="flex flex-col gap-1.5">
                <label htmlFor={`${typeId}-${field.id}`} className="text-base font-medium">
                  {fill(dict.fieldType, { n })}
                </label>
                <select
                  id={`${typeId}-${field.id}`}
                  value={field.type}
                  disabled={saving}
                  onChange={(event) => change(changeField(fields, field.id, { type: event.target.value as TemplateField["type"] }))}
                  className="min-h-11 rounded-control border border-border bg-sheet px-3 text-base text-text hover:border-text"
                >
                  <option value="text">{dict.text}</option>
                  <option value="long_text">{dict.longText}</option>
                </select>
              </div>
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
        <Button type="submit" loading={saving} loadingLabel={dict.saving}>
          {dict.save}
        </Button>
      </div>
      {paste && pasted && (
        <PasteFields
          dict={dict}
          text={paste.text}
          result={pasted}
          basicNames={basicNames}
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
  );
}
