"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { entityFieldErrors, translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import { outcomeUnknown } from "@/lib/api/client";
import { BASIC_FIELDS } from "@/lib/editor/entity-fields";
import { entityEditApi, type Entity, type TemplateField } from "@/lib/entities/client";
import {
  afterSave, differences, fieldValue, keepOrphan, orphanValues, rebase, saveDraft, setField, takeSaved,
  withRemovals, type Edits, type Removed,
} from "@/lib/entities/draft";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { GuardedLink, useLeaveWarning } from "../leave-guard";
import { TextArea } from "../TextArea";
import { TextField } from "../TextField";
import { Appearances, sceneCount, useAppearances } from "./Appearances";
import { ConflictCompare } from "./ConflictCompare";
import { OrphanValues } from "./OrphanValues";
import { PageSkeleton } from "./PageSkeleton";

export type EntityDict = Pick<Dictionary, "entities" | "leave" | "errors"> & { structure: Dictionary["editor"]["structure"] };

type Form = {
  entity: Entity;
  template: TemplateField[];
  edits: Edits;
  removed: Removed;
  /** Hay que elegir entre lo escrito y lo guardado. */
  conflict: { unsure: boolean } | null;
  gone: boolean;
};

type Props = { lang: Locale; projectId: string; entityId: string; dict: EntityDict };

export function EntityForm({ lang, projectId, entityId, dict }: Props) {
  const t = dict.entities;
  const router = useRouter();
  const [form, setForm] = useState<Form | null>(null);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const [again, setAgain] = useState(0);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success" | "info"; text: string } | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [ask, setAsk] = useState<"delete" | "useSaved" | null>(null);
  const busy = useRef(false);
  const formElement = useRef<HTMLFormElement>(null);
  const appearances = useAppearances(entityId);
  const list = `/${lang}/projects/${projectId}/entities`;

  // Cuenta lo escrito sin guardar y lo marcado para borrar.
  const dirty =
    form !== null &&
    [form.edits, withRemovals(form.edits, form.removed)].some((edits) => Object.keys(rebase(form.entity, edits)).length > 0);
  useLeaveWarning(dirty);

  // Se pide al mostrar la página y al volver a la pestaña: la ficha y la plantilla pudieron cambiar. Lo escrito se
  // conserva; si entretanto la ficha cambió, hay que elegir.
  useEffect(() => {
    let late = false;
    async function load() {
      const found = await entityEditApi.get(entityId);
      const template = found.ok ? await entityEditApi.getTemplate(found.data.kind) : null;
      if (late || busy.current) return;
      if (!found.ok && found.error.status === 404) {
        setForm((f) => f && { ...f, gone: true });
        return setLoadError(found.error);
      }
      if (!found.ok) return setLoadError(found.error);
      if (!template?.ok) return setLoadError(template?.error ?? null);
      setLoadError(null);
      const entity = found.data;
      const fields = template.data.fields;
      setForm((f) => {
        if (!f) return { entity, template: fields, edits: {}, removed: new Set(), conflict: null, gone: false };
        const keys = new Set(fields.map((field) => field.key));
        const newer = entity.version > f.entity.version;
        const current = newer ? entity : f.entity;
        const edits = newer ? rebase(entity, f.edits) : f.edits;
        // Sin nada que se pueda enviar no hay qué elegir, tampoco si el conflicto ya estaba abierto.
        const open = differences(current, withRemovals(edits, f.removed), keys).length > 0;
        const conflict = !open ? null : newer ? { unsure: false } : f.conflict;
        return { ...f, entity: current, template: fields, edits, conflict };
      });
    }
    const onVisible = () => document.visibilityState === "visible" && void load();
    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      late = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [entityId, again]);

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setAsk(null);
    },
    [],
  );

  if (!form) {
    if (!loadError) return <PageSkeleton label={t.loading} />;
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{loadError.status === 404 ? t.gone : translateEntityError(dict.errors, loadError)}</p>
        {loadError.status !== 404 && (
          <Button
            variant="secondary"
            onClick={() => {
              setLoadError(null);
              setAgain((n) => n + 1);
            }}
          >
            {t.retry}
          </Button>
        )}
      </div>
    );
  }

  const { entity, template, edits, removed, conflict, gone } = form;
  const templateKeys = new Set(template.map((f) => f.key));
  const toSave = withRemovals(edits, removed);
  const diffs = differences(entity, toSave, templateKeys);
  const orphans = orphanValues(entity, edits, removed, templateKeys);
  const locked = saving || deleting;

  const label = (id: string) => {
    if (id === "name") return t.nameLabel;
    if (Object.hasOwn(t.fields, id)) return t.fields[id as keyof typeof t.fields];
    return template.find((f) => f.key === id)?.label ?? t.removedField;
  };

  function change(id: string, value: string) {
    setForm((f) => f && { ...f, edits: setField(f.entity, f.edits, id, value) });
    setMessage(null);
    setFieldErrors((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)));
  }

  /** «Borrar» y «No borrar» no tocan lo escrito: solo la marca. */
  function markOrphan(key: string, remove: boolean) {
    setForm((f) => {
      if (!f) return f;
      return remove ? { ...f, removed: new Set([...f.removed, key]) } : { ...f, ...keepOrphan(f.edits, f.removed, key) };
    });
    setMessage(null);
  }

  function focusField(id: string) {
    const element = formElement.current?.elements.namedItem(id);
    if (element instanceof HTMLElement) element.focus();
  }

  async function save() {
    if (locked || gone) return;
    setMessage(null);
    setFieldErrors({});
    if (edits.name !== undefined && !edits.name.trim()) {
      setFieldErrors({ name: dict.errors.entityFields.name });
      return focusField("name");
    }
    const restoreFocus = keepFocus();
    busy.current = true;
    setSaving(true);
    const result = await saveDraft(entityEditApi, entity, toSave, templateKeys);
    // Un conflicto pudo venir con la plantilla ya cambiada: se pide antes de decidir qué se puede ofrecer.
    let fields = template;
    if (result.kind === "conflict") {
      const fresh = await entityEditApi.getTemplate(entity.kind);
      if (fresh.ok) fields = fresh.data.fields;
    }
    const keys = new Set(fields.map((f) => f.key));
    busy.current = false;
    setSaving(false);
    restoreFocus();
    // Texto escrito en un campo que ya no está en la plantilla: no viaja, y hay que decirlo.
    const unsent = (saved: Entity, next: { edits: Edits; removed: Removed }) =>
      orphanValues(saved, next.edits, next.removed, keys).some((orphan) => orphan.unsaved);
    if (result.kind === "saved" || result.kind === "conflict") {
      const next = afterSave(result.entity, edits, removed, result.kind === "saved");
      const left = differences(result.entity, withRemovals(next.edits, next.removed), keys);
      const open = result.kind === "conflict" && left.length > 0;
      setForm((f) => f && { ...f, entity: result.entity, template: fields, ...next, conflict: open ? { unsure: result.unsure } : null });
      if (!open) {
        // Tras un conflicto sin nada que elegir puede no haberse guardado nada: entonces no se afirma.
        const pending = unsent(result.entity, next);
        const saved = result.kind === "saved" ? `${t.saved} ` : "";
        setMessage(pending ? { kind: "info", text: `${saved}${t.orphansPending}` } : { kind: "success", text: t.saved });
      }
    } else if (result.kind === "nothing") {
      // Nada que enviar; lo marcado que nunca se llegó a guardar se descarta ahora, como dice su aviso.
      const next = afterSave(entity, edits, removed, true);
      setForm((f) => f && { ...f, ...next, conflict: null });
      setMessage({ kind: "info", text: unsent(entity, next) ? t.orphansPending : t.nothingToSave });
    } else if (result.kind === "gone") {
      setForm((f) => f && { ...f, gone: true, conflict: null });
    } else {
      const byField = entityFieldErrors(dict.errors, result.error);
      setFieldErrors(byField);
      setMessage({ kind: "error", text: translateEntityError(dict.errors, result.error) });
      const first = Object.keys(byField)[0];
      if (first) requestAnimationFrame(() => focusField(first));
      if (result.error.code === "invalid_extra") setAgain((n) => n + 1); // la plantilla pudo cambiar
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!conflict || diffs.length === 0) void save(); // con un conflicto abierto se elige en el aviso
  }

  async function remove() {
    setAsk(null);
    busy.current = true;
    setDeleting(true);
    setMessage(null);
    const result = await entityEditApi.remove(entity.id);
    let removed = result.ok || result.error.status === 404;
    if (!result.ok && outcomeUnknown(result.error)) {
      const check = await entityEditApi.get(entity.id);
      removed = !check.ok && check.error.status === 404;
    }
    busy.current = false;
    setDeleting(false);
    if (!removed) {
      if (!result.ok) setMessage({ kind: "error", text: translateEntityError(dict.errors, result.error) });
      return;
    }
    setForm((f) => f && { ...f, edits: {}, removed: new Set(), conflict: null, gone: true });
    router.replace(list);
  }

  function field(id: string, multiline: boolean, max: number, text: string) {
    const props = {
      name: id,
      label: text,
      value: fieldValue(entity, edits, id),
      maxLength: max,
      error: fieldErrors[id],
      readOnly: locked,
      autoComplete: "off",
      onChange: (event: { target: { value: string } }) => change(id, event.target.value),
    };
    return multiline ? <TextArea key={id} {...props} /> : <TextField key={id} {...props} />;
  }

  const count = appearances.state.phase === "ready" ? sceneCount(appearances.state.books) : null;
  const countText =
    count === null ? t.deleteCountUnknown
    : count === 0 ? t.deleteCountNone
    : count === 1 ? t.deleteCountOne
    : fill(t.deleteCountOther, { n: count });

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="heading-display text-xl font-semibold break-words">{entity.name}</h1>
        <p className="text-sm text-text-muted">
          {entity.kind === "character" ? t.character : t.place}
          {" · "}
          {entity.series_id ? t.fromSeries : t.fromBook}
        </p>
        {entity.series_id && <p className="rounded-control border border-border bg-surface p-3">{t.seriesNotice}</p>}
      </div>

      {gone && (
        <p role="alert" className="rounded-control border border-error bg-error-surface p-3">
          {t.gone}
        </p>
      )}

      {conflict && diffs.length > 0 && (
        <ConflictCompare
          unsure={conflict.unsure}
          differences={diffs}
          label={label}
          busy={saving}
          onKeepMine={() => void save()}
          onUseSaved={() => setAsk("useSaved")}
          dict={t}
        />
      )}

      <form ref={formElement} onSubmit={onSubmit} noValidate aria-label={entity.name} className="flex flex-col gap-4">
        {field("name", false, 200, t.nameLabel)}
        {BASIC_FIELDS[entity.kind].map((id) => field(id, id !== "age", id === "age" ? 100 : 10_000, t.fields[id]))}
        {template.map((f) => field(f.key, f.type === "long_text", 10_000, f.label))}
        <GuardedLink
          href={`/${lang}/templates/${entity.kind}`}
          leave={dict.leave}
          className="inline-flex min-h-9 self-start items-center rounded-control font-medium text-accent underline underline-offset-4"
        >
          {t.editTemplate}
        </GuardedLink>
        {!(conflict && diffs.length > 0) && (
          <Button type="submit" loading={saving} loadingLabel={t.saving} disabled={gone || deleting} className="self-start">
            {t.save}
          </Button>
        )}
        <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>
      </form>

      {orphans.length > 0 && (
        <OrphanValues
          orphans={orphans}
          disabled={locked}
          onRemove={(key) => markOrphan(key, true)}
          onKeep={(key) => markOrphan(key, false)}
          dict={t}
        />
      )}

      <Appearances
        lang={lang}
        state={appearances.state}
        onRetry={appearances.retry}
        dict={t}
        structure={dict.structure}
        leave={dict.leave}
        errors={dict.errors}
      />

      <Button variant="secondary" onClick={() => setAsk("delete")} loading={deleting} loadingLabel={t.deleting} disabled={gone || saving} className="self-start">
        {t.deleteCard}
      </Button>

      <ConfirmDialog
        open={ask === "delete"}
        title={fill(t.deleteTitle, { name: entity.name })}
        confirmLabel={t.deleteConfirm}
        cancelLabel={t.cancel}
        onCancel={() => setAsk(null)}
        onConfirm={() => void remove()}
      >
        <p>{t.deleteBody}</p>
        <p className="mt-2 font-medium">{countText}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={ask === "useSaved"}
        title={t.useSavedTitle}
        confirmLabel={t.useSavedConfirm}
        cancelLabel={t.cancel}
        onCancel={() => setAsk(null)}
        onConfirm={() => {
          setAsk(null);
          setForm((f) => f && { ...f, ...takeSaved(f.entity, f.edits, templateKeys), conflict: null });
        }}
      >
        <p>{t.useSavedBody}</p>
      </ConfirmDialog>
    </div>
  );
}
