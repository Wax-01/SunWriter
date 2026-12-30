"use client";

// Un grupo: su nombre, sus campos y sus tipos. Cada parte se guarda por separado.
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { CaretDown, CaretRight } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import type { ApiResult } from "@/lib/api/client";
import { neighborsForMove } from "@/lib/editor/reorder";
import { entityEditApi, type EntityType, type Group, type Template } from "@/lib/entities/client";
import { fieldName, groupName } from "@/lib/entities/groups";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { GuardedLink } from "../leave-guard";
import { TextField } from "../TextField";
import { NameForm } from "./NameForm";
import { PageSkeleton } from "./PageSkeleton";
import { TemplateEditor } from "./TemplateEditor";
import { useGroups } from "./use-groups";

type Props = {
  lang: Locale;
  projectId: string;
  groupId: string;
  seriesId: string | null;
  dict: Pick<Dictionary, "templates" | "entities" | "errors" | "leave">;
};

const notFound: ApiResult<never> = { ok: false, error: { status: 404, code: "not_found" } };

export function GroupEditor({ lang, projectId, groupId, seriesId, dict }: Props) {
  const t = dict.templates;
  const names = dict.entities;
  const { groups, error, reload } = useGroups(projectId);
  const [newType, setNewType] = useState("");
  const [typeError, setTypeError] = useState<string>();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<"add" | "other" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<{ type: EntityType; count: number } | null>(null);
  const focusNext = useRef<string[]>([]);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const group = groups?.find((g) => g.id === groupId);

  useEffect(() => {
    for (const target of focusNext.current) {
      const element = root.current?.querySelector<HTMLElement>(`[data-focus="${target}"], [name="${target}"]`);
      if (element && !(element as HTMLButtonElement).disabled) {
        element.focus();
        break;
      }
    }
    focusNext.current = [];
  }, [groups]);

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setTypeError(undefined);
      setDeleting(null);
    },
    [],
  );

  const back = (
    <GuardedLink
      href={`/${lang}/projects/${projectId}/groups`}
      leave={dict.leave}
      className="self-start rounded-control text-accent underline underline-offset-4"
    >
      {t.backToGroups}
    </GuardedLink>
  );

  if (!groups && !error) return <PageSkeleton label={t.loading} />;
  if (!group) {
    return (
      <div className="mx-auto flex w-full max-w-2xl flex-col items-start gap-4 px-4 py-10">
        {back}
        <p role="alert">{error && !groups ? translateEntityError(dict.errors, error) : t.groupGone}</p>
        {error && !groups && (
          <Button variant="secondary" onClick={() => void reload()}>
            {t.retry}
          </Button>
        )}
      </div>
    );
  }

  const types = group.types;
  const ids = types.map((type) => type.id);
  const title = groupName(group, names);

  /** Para resolver un conflicto: lo guardado ahora. */
  const read = async (pick: (group: Group) => Template | undefined): Promise<ApiResult<Template>> => {
    const result = await entityEditApi.listGroups(projectId);
    if (!result.ok) return result;
    const current = result.data.groups.find((g) => g.id === groupId);
    const found = current && pick(current);
    return found ? { ok: true, data: found } : notFound;
  };

  const shared = {
    usage: () => entityEditApi.getUsage(groupId),
    onSaved: () => void reload(),
    names,
    dict: t,
    errors: dict.errors,
  };

  async function addType(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.elements.namedItem("new-type") as HTMLInputElement;
    setMessage(null);
    if (!newType.trim()) {
      setTypeError(t.nameRequired);
      return input.focus();
    }
    setTypeError(undefined);
    const restoreFocus = keepFocus();
    setBusy("add");
    const result = await entityEditApi.createType(groupId, newType.trim());
    if (result.ok) {
      setNewType("");
      setOpen((o) => new Set([...o, result.data.id]));
    } else setMessage(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
    restoreFocus();
  }

  async function move(typeId: string, by: -1 | 1) {
    if (busy) return;
    const target = neighborsForMove(ids, typeId, ids.indexOf(typeId) + by);
    if (!target) return;
    setBusy("other");
    setMessage(null);
    const result = await entityEditApi.moveType(typeId, target);
    focusNext.current = by < 0 ? [`up-${typeId}`, `down-${typeId}`] : [`down-${typeId}`, `up-${typeId}`];
    if (!result.ok) setMessage(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
  }

  async function askDelete(type: EntityType) {
    if (busy) return;
    setBusy("other");
    setMessage(null);
    const usage = await entityEditApi.getUsage(groupId);
    setBusy(null);
    if (!usage.ok) return setMessage(translateEntityError(dict.errors, usage.error));
    setDeleting({ type, count: usage.data.types[type.id] ?? 0 });
  }

  async function remove(typeId: string) {
    setDeleting(null);
    setBusy("other");
    const result = await entityEditApi.deleteType(typeId);
    if (result.ok) focusNext.current = ["new-type"];
    else setMessage(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
  }

  return (
    <div ref={root} className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-10">
      <div className="flex flex-col gap-6">
        {back}
        <h1 className="text-xl font-semibold break-words">{fill(t.groupTitle, { name: title })}</h1>
        <p className="rounded-control border border-border bg-surface p-3">{seriesId ? t.seriesNotice : t.notice}</p>
        <NameForm
          name={title}
          label={t.groupNameLabel}
          save={(name) => entityEditApi.updateGroup(groupId, { baseVersion: group.version, name })}
          onSaved={() => void reload()}
          dict={t}
          errors={dict.errors}
        />
      </div>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t.fieldsTitle}</h2>
          <p className="text-sm text-text-muted">{t.fieldsHint}</p>
          <p className="text-sm text-text-muted">{t.typesHelp}</p>
        </div>
        <TemplateEditor
          key={groupId}
          template={group}
          label={t.fieldsTitle}
          read={() => read((g) => g)}
          save={(patch) => entityEditApi.updateGroup(groupId, patch)}
          reserved={[names.nameLabel]}
          {...shared}
        />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t.typesTitle}</h2>
          <p className="text-sm text-text-muted">{t.typesIntro}</p>
        </div>
        {types.length === 0 && <p className="text-text-muted">{t.noTypes}</p>}
        <ul className="flex flex-col divide-y divide-divider">
          {types.map((type, index) => {
            const expanded = open.has(type.id);
            const bodyId = `${id}-${type.id}`;
            return (
              <li key={type.id} className="flex flex-col gap-3 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="min-w-0">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={bodyId}
                      onClick={() => setOpen((o) => new Set(expanded ? [...o].filter((x) => x !== type.id) : [...o, type.id]))}
                      className="flex min-h-10 items-center gap-1.5 rounded-control px-1 text-left font-semibold break-words hover:bg-sheet active:bg-divider"
                    >
                      {expanded ? <CaretDown aria-hidden="true" size={16} /> : <CaretRight aria-hidden="true" size={16} />}
                      {fill(t.editType, { name: type.name })}
                    </button>
                  </h3>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant="secondary"
                      data-focus={`up-${type.id}`}
                      aria-label={fill(t.upGroup, { name: type.name })}
                      disabled={index === 0}
                      onClick={() => void move(type.id, -1)}
                    >
                      {t.up}
                    </Button>
                    <Button
                      variant="secondary"
                      data-focus={`down-${type.id}`}
                      aria-label={fill(t.downGroup, { name: type.name })}
                      disabled={index === types.length - 1}
                      onClick={() => void move(type.id, 1)}
                    >
                      {t.down}
                    </Button>
                    <Button variant="secondary" aria-label={fill(t.deleteNamed, { name: type.name })} onClick={() => void askDelete(type)}>
                      {t.delete}
                    </Button>
                  </div>
                </div>
                {/* Siempre montado: plegarlo no pierde lo escrito. */}
                <div id={bodyId} hidden={!expanded} className={expanded ? "flex flex-col gap-4 pl-4" : undefined}>
                  <NameForm
                    name={type.name}
                    label={t.typeNameLabel}
                    save={(name) => entityEditApi.updateType(type.id, { baseVersion: type.version, name })}
                    onSaved={() => void reload()}
                    dict={t}
                    errors={dict.errors}
                  />
                  <TemplateEditor
                    template={type}
                    label={fill(t.editType, { name: type.name })}
                    read={() => read((g) => g.types.find((x) => x.id === type.id))}
                    save={(patch) => entityEditApi.updateType(type.id, patch)}
                    reserved={[names.nameLabel, ...group.fields.map((f) => fieldName(f, names) ?? "")]}
                    {...shared}
                  />
                </div>
              </li>
            );
          })}
        </ul>
        <form onSubmit={addType} noValidate aria-label={t.addType} className="flex flex-col gap-3">
          <TextField
            name="new-type"
            label={t.newTypeLabel}
            value={newType}
            maxLength={100}
            autoComplete="off"
            readOnly={busy === "add"}
            error={typeError}
            onChange={(event) => {
              setNewType(event.target.value);
              setTypeError(undefined);
            }}
          />
          <Button type="submit" variant="secondary" loading={busy === "add"} loadingLabel={t.adding} className="self-start">
            {t.addType}
          </Button>
        </form>
        <FormMessage>{message && <p>{message}</p>}</FormMessage>
      </section>

      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? fill(t.deleteTypeTitle, { name: deleting.type.name }) : ""}
        confirmLabel={t.deleteTypeConfirm}
        cancelLabel={t.cancel}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && void remove(deleting.type.id)}
      >
        {deleting && (
          <p>
            {deleting.count === 0 ? t.deleteTypeNone
            : deleting.count === 1 ? t.deleteTypeOne
            : fill(t.deleteTypeOther, { n: deleting.count })}
          </p>
        )}
      </ConfirmDialog>
    </div>
  );
}
