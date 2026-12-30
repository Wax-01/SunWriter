"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { entityFieldErrors, translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import { appearanceCount } from "@/lib/entities/appearances";
import { outcomeUnknown } from "@/lib/api/client";
import { entityEditApi, type Entity, type Group } from "@/lib/entities/client";
import { cardKind, fieldName, templateOf } from "@/lib/entities/groups";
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
import { Appearances, useAppearances } from "./Appearances";
import { ConflictCompare } from "./ConflictCompare";
import { MoveCard } from "./MoveCard";
import { OrphanValues } from "./OrphanValues";
import { PageSkeleton } from "./PageSkeleton";

export type EntityDict = Pick<Dictionary, "entities" | "leave" | "errors"> & { structure: Dictionary["editor"]["structure"] };

type Form = {
  entity: Entity;
  /** Los grupos del libro (o de su saga): de ellos sale la plantilla de la ficha. */
  groups: Group[];
  edits: Edits;
  removed: Removed;
  /** Hay que elegir entre lo escrito y lo guardado. */
  conflict: { unsure: boolean } | null;
  gone: boolean;
};

type Props = { lang: Locale; projectId: string; entityId: string; dict: EntityDict };

/** La plantilla de la ficha; null si su grupo no está en la lista. */
function templateIn(groups: readonly Group[], entity: Entity) {
  const group = groups.find((g) => g.id === entity.group_id);
  return group ? templateOf(group, entity.type_id) : null;
}
const keysOf = (fields: readonly { key: string }[]) => new Set(fields.map((f) => f.key));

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
  const [moving, setMoving] = useState(false);
  const [moveMessage, setMoveMessage] = useState<{ kind: "error" | "success" | "info"; text: string } | null>(null);
  const busy = useRef(false);
  const formElement = useRef<HTMLFormElement>(null);
  const appearances = useAppearances(entityId);
  const list = `/${lang}/projects/${projectId}/entities`;

  // Cuenta lo escrito sin guardar y lo marcado para borrar.
  const dirty =
    form !== null &&
    [form.edits, withRemovals(form.edits, form.removed)].some((edits) => Object.keys(rebase(form.entity, edits)).length > 0);
  useLeaveWarning(dirty);

  // Se pide al mostrar la página y al volver a la pestaña: la ficha y los grupos pudieron cambiar. Lo escrito se
  // conserva; si entretanto la ficha cambió, hay que elegir.
  useEffect(() => {
    let late = false;
    async function load() {
      const [found, listed] = await Promise.all([entityEditApi.get(entityId), entityEditApi.listGroups(projectId)]);
      if (late || busy.current) return;
      if (!found.ok && found.error.status === 404) {
        setForm((f) => f && { ...f, gone: true });
        return setLoadError(found.error);
      }
      if (!found.ok) return setLoadError(found.error);
      if (!listed.ok) return setLoadError(listed.error);
      const entity = found.data;
      const groups = listed.data.groups;
      const fields = templateIn(groups, entity);
      // La ficha cambió de grupo entre las dos lecturas: se pide de nuevo al reintentar.
      if (!fields) return setLoadError({ status: 0, code: "unknown" });
      setLoadError(null);
      setForm((f) => {
        if (!f) return { entity, groups, edits: {}, removed: new Set(), conflict: null, gone: false };
        const newer = entity.version > f.entity.version;
        // Quitar un campo no cambia la versión de la ficha, pero sí lo que le sobra.
        const current = newer ? entity : { ...f.entity, surplus: entity.surplus };
        const edits = newer ? rebase(entity, f.edits) : f.edits;
        const keys = keysOf(templateIn(groups, current) ?? fields);
        // Sin nada que se pueda enviar no hay qué elegir, tampoco si el conflicto ya estaba abierto.
        const open = differences(current, withRemovals(edits, f.removed), keys).length > 0;
        const conflict = !open ? null : newer ? { unsure: false } : f.conflict;
        return { ...f, entity: current, groups, edits, conflict };
      });
    }
    const onVisible = () => document.visibilityState === "visible" && void load();
    void load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      late = true;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [entityId, projectId, again]);

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setMoveMessage(null);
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

  const { entity, groups, edits, removed, conflict, gone } = form;
  const template = templateIn(groups, entity) ?? [];
  const templateKeys = keysOf(template);
  const toSave = withRemovals(edits, removed);
  const diffs = differences(entity, toSave, templateKeys);
  const orphans = orphanValues(entity, edits, removed, templateKeys);
  const locked = saving || deleting || moving;

  /** Cómo se llama un campo que la ficha ya no tiene; null si no se sabe. */
  const surplusName = (key: string) => {
    const found = entity.surplus.find((s) => s.key === key);
    return found ? fieldName(found, t) : null;
  };

  const label = (id: string) => {
    if (id === "name") return t.nameLabel;
    const field = template.find((f) => f.key === id);
    return (field ? fieldName(field, t) : surplusName(id)) ?? t.removedField;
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
    let latest = groups;
    if (result.kind === "conflict") {
      const fresh = await entityEditApi.listGroups(projectId);
      if (fresh.ok) latest = fresh.data.groups;
    }
    const keys = keysOf((result.kind === "conflict" ? templateIn(latest, result.entity) : null) ?? template);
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
      setForm((f) => f && { ...f, entity: result.entity, groups: latest, ...next, conflict: open ? { unsure: result.unsure } : null });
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

  /** Cambiar de grupo o de tipo cambia los campos: se hace aparte y sin nada a medio escribir. */
  async function move(groupId: string, typeId: string | null) {
    if (locked || gone) return;
    if (dirty) return setMoveMessage({ kind: "info", text: t.saveFirst });
    setMoveMessage(null);
    setMessage(null);
    const restoreFocus = keepFocus();
    busy.current = true;
    setMoving(true);
    const result = await entityEditApi.update(entity.id, {
      baseVersion: entity.version,
      ...(groupId !== entity.group_id && { groupId }),
      typeId,
    });
    const fresh = result.ok ? await entityEditApi.listGroups(projectId) : null;
    busy.current = false;
    setMoving(false);
    restoreFocus();
    if (!result.ok) {
      setMoveMessage({ kind: "error", text: translateEntityError(dict.errors, result.error) });
      return setAgain((n) => n + 1); // la ficha, el grupo o el tipo pudieron cambiar
    }
    setForm((f) => f && { ...f, entity: result.data, groups: fresh?.ok ? fresh.data.groups : f.groups, edits: {}, removed: new Set(), conflict: null });
    setMoveMessage({ kind: "success", text: t.moved });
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

  const found = appearances.state.phase === "ready" ? appearanceCount(appearances.state.books) : null;
  const countText =
    found === null ? t.deleteCountUnknown
    : found.n === 0 ? t.deleteCountNone
    : found.n === 1 ? { scenes: t.deleteCountOne, chapters: t.deleteCountChaptersOne, places: t.deleteCountPlacesOne }[found.unit]
    : fill(
        { scenes: t.deleteCountOther, chapters: t.deleteCountChaptersOther, places: t.deleteCountPlacesOther }[found.unit],
        { n: found.n },
      );

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold break-words">{entity.name}</h1>
        <p className="text-sm break-words text-text-muted">{cardKind(entity, groups, t)}</p>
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
        {template.map((f) => field(f.key, f.type === "long_text", 10_000, fieldName(f, t) ?? t.removedField))}
        <GuardedLink
          href={`/${lang}/projects/${projectId}/groups/${entity.group_id}`}
          leave={dict.leave}
          className="inline-flex min-h-9 self-start items-center rounded-control font-medium text-accent underline underline-offset-4"
        >
          {t.editFields}
        </GuardedLink>
        {!(conflict && diffs.length > 0) && (
          <Button type="submit" loading={saving} loadingLabel={t.saving} disabled={gone || deleting || moving} className="self-start">
            {t.save}
          </Button>
        )}
        <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>
      </form>

      {orphans.length > 0 && (
        <OrphanValues
          orphans={orphans}
          nameOf={surplusName}
          disabled={locked}
          onRemove={(key) => markOrphan(key, true)}
          onKeep={(key) => markOrphan(key, false)}
          dict={t}
        />
      )}

      <MoveCard
        groups={groups}
        groupId={entity.group_id}
        typeId={entity.type_id}
        busy={moving}
        disabled={gone || saving || deleting}
        message={moveMessage}
        onMove={(groupId, typeId) => void move(groupId, typeId)}
        dict={t}
      />

      <Appearances
        lang={lang}
        state={appearances.state}
        onRetry={appearances.retry}
        dict={t}
        structure={dict.structure}
        leave={dict.leave}
        errors={dict.errors}
      />

      <Button variant="secondary" onClick={() => setAsk("delete")} loading={deleting} loadingLabel={t.deleting} disabled={gone || saving || moving} className="self-start">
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
