"use client";

// Los grupos de un libro (o de su saga): crear, ordenar, borrar y copiar los de otro libro.
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import { fill } from "@/i18n/format";
import { mayTakeFocus } from "@/lib/editor/focus";
import { neighborsForMove } from "@/lib/editor/reorder";
import { entityEditApi, type Group } from "@/lib/entities/client";
import { groupName } from "@/lib/entities/groups";
import { manuscriptApi, type Project } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { GuardedLink } from "../leave-guard";
import { SelectField } from "../SelectField";
import { Skeleton } from "../Skeleton";
import { TextField } from "../TextField";
import { useGroups } from "./use-groups";

type Props = {
  lang: Locale;
  projectId: string;
  seriesId: string | null;
  dict: Pick<Dictionary, "templates" | "entities" | "errors" | "leave">;
};
type Message = { kind: "error" | "success"; text: string };
type Deleting = { group: Group; count: number; moveTo: string };

export function GroupList({ lang, projectId, seriesId, dict }: Props) {
  const t = dict.templates;
  const names = dict.entities;
  const { groups, error, reload } = useGroups(projectId);
  const [busy, setBusy] = useState<"add" | "copy" | "other" | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string>();
  const [deleting, setDeleting] = useState<Deleting | null>(null);
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [from, setFrom] = useState("");
  const [projectsError, setProjectsError] = useState<ApiError | null>(null);
  /** Sube con «Reintentar»: vuelve a pedir la lista de libros. */
  const [attempt, setAttempt] = useState(0);
  const retried = useRef(false);
  /** Lo que debe recibir el foco cuando llegue la lista nueva (`data-focus`). */
  const focusNext = useRef<string[]>([]);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let late = false;
    void manuscriptApi.listProjects().then((result) => {
      if (late) return;
      if (!result.ok) return setProjectsError(result.error);
      setProjectsError(null);
      setProjects(result.data.projects);
    });
    return () => {
      late = true;
    };
  }, [attempt]);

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

  // Tras «Reintentar», que desaparece: el foco pasa a lo que lo sustituye, si la persona no se fue a otro sitio.
  useEffect(() => {
    if (!retried.current || !projects) return;
    retried.current = false;
    if (mayTakeFocus<Node>(document.activeElement, document.body)) {
      root.current?.querySelector<HTMLElement>('[data-focus="from"]')?.focus();
    }
  }, [projects]);

  useLayoutEffect(
    () => () => {
      setMessage(null);
      setDeleting(null);
      setNameError(undefined);
    },
    [],
  );

  const failed = (text: string) => setMessage({ kind: "error", text });

  if (!groups) {
    if (!error) {
      return (
        <div role="status" aria-busy="true" className="flex flex-col gap-3">
          <span className="sr-only">{names.loading}</span>
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      );
    }
    return (
      <div className="flex flex-col items-start gap-3">
        <p role="alert">{translateEntityError(dict.errors, error)}</p>
        <Button variant="secondary" onClick={() => void reload()}>
          {names.retry}
        </Button>
      </div>
    );
  }

  const ids = groups.map((group) => group.id);
  // Copiar de un libro de la misma saga no haría nada: sus grupos son estos.
  const others = projects?.filter((p) => p.id !== projectId && (!seriesId || p.series_id !== seriesId)) ?? null;

  async function move(id: string, by: -1 | 1) {
    if (busy) return;
    const target = neighborsForMove(ids, id, ids.indexOf(id) + by);
    if (!target) return;
    setBusy("other");
    setMessage(null);
    const result = await entityEditApi.moveGroup(id, target);
    focusNext.current = by < 0 ? [`up-${id}`, `down-${id}`] : [`down-${id}`, `up-${id}`];
    if (!result.ok) failed(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
  }

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const input = event.currentTarget.elements.namedItem("group") as HTMLInputElement;
    setMessage(null);
    if (!name.trim()) {
      setNameError(t.nameRequired);
      return input.focus();
    }
    setNameError(undefined);
    const restoreFocus = keepFocus();
    setBusy("add");
    const result = await entityEditApi.createGroup(projectId, name.trim());
    if (result.ok) setName("");
    else failed(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
    restoreFocus();
  }

  async function askDelete(group: Group) {
    if (busy) return;
    setBusy("other");
    setMessage(null);
    const usage = await entityEditApi.getUsage(group.id);
    setBusy(null);
    if (!usage.ok) return failed(translateEntityError(dict.errors, usage.error));
    setDeleting({ group, count: usage.data.entities, moveTo: ids.find((id) => id !== group.id) ?? "" });
  }

  async function remove({ group, count, moveTo }: Deleting) {
    setDeleting(null);
    setBusy("other");
    const result = await entityEditApi.deleteGroup(group.id, count > 0 ? moveTo : undefined);
    if (result.ok) focusNext.current = ["group"];
    else failed(translateEntityError(dict.errors, result.error));
    await reload();
    setBusy(null);
  }

  async function copy(event: FormEvent) {
    event.preventDefault();
    if (busy || !from) return;
    setMessage(null);
    const restoreFocus = keepFocus();
    setBusy("copy");
    const result = await entityEditApi.copyGroups(projectId, from);
    if (result.ok) setMessage({ kind: "success", text: t.groupsCopied });
    else {
      const text = translateEntityError(dict.errors, result.error);
      failed(result.error.code === "limit_reached" ? `${text} ${t.nothingCopied}` : text);
    }
    await reload();
    setBusy(null);
    restoreFocus();
  }

  return (
    <div ref={root} className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <ul aria-label={t.listLabel} className="divide-y divide-divider rounded-sheet border border-divider bg-sheet">
          {groups.map((group, index) => {
            const title = groupName(group, names);
            const counts = [
              group.fields.length === 1 ? t.fieldsOne : fill(t.fieldsOther, { n: group.fields.length }),
              group.types.length === 1 ? t.typesOne : fill(t.typesOther, { n: group.types.length }),
            ].join(" · ");
            return (
              <li key={group.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <GuardedLink
                  href={`/${lang}/projects/${projectId}/groups/${group.id}`}
                  leave={dict.leave}
                  className="flex min-w-0 flex-col rounded-control"
                >
                  <span className="font-medium break-words text-accent underline underline-offset-4">{title}</span>
                  <span className="text-sm text-text-muted">{counts}</span>
                </GuardedLink>
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant="secondary"
                    data-focus={`up-${group.id}`}
                    aria-label={fill(t.upGroup, { name: title })}
                    disabled={index === 0}
                    onClick={() => void move(group.id, -1)}
                  >
                    {t.up}
                  </Button>
                  <Button
                    variant="secondary"
                    data-focus={`down-${group.id}`}
                    aria-label={fill(t.downGroup, { name: title })}
                    disabled={index === groups.length - 1}
                    onClick={() => void move(group.id, 1)}
                  >
                    {t.down}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-label={fill(t.deleteNamed, { name: title })}
                    disabled={groups.length === 1}
                    onClick={() => void askDelete(group)}
                  >
                    {t.delete}
                  </Button>
                </div>
              </li>
            );
          })}
        </ul>
        {groups.length === 1 && <p className="text-sm text-text-muted">{t.lastGroup}</p>}
      </div>

      <form onSubmit={add} noValidate aria-label={t.newGroup} className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t.newGroup}</h2>
        <TextField
          name="group"
          label={t.groupNameLabel}
          value={name}
          maxLength={100}
          autoComplete="off"
          readOnly={busy === "add"}
          error={nameError}
          onChange={(event) => {
            setName(event.target.value);
            setNameError(undefined);
          }}
        />
        <Button type="submit" loading={busy === "add"} loadingLabel={t.adding} className="self-start">
          {t.addGroup}
        </Button>
      </form>

      <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>

      <form onSubmit={copy} aria-label={t.copyGroupsTitle} className="flex flex-col gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t.copyGroupsTitle}</h2>
          <p className="text-sm text-text-muted">{t.copyGroupsHint}</p>
        </div>
        {!projects && projectsError ? (
          <div className="flex flex-col items-start gap-3">
            <p role="alert">{translateEntityError(dict.errors, projectsError)}</p>
            <Button
              variant="secondary"
              onClick={() => {
                retried.current = true;
                setAttempt((n) => n + 1);
              }}
            >
              {names.retry}
            </Button>
          </div>
        ) : others?.length === 0 ? (
          <p data-focus="from" tabIndex={-1} className="rounded-control text-text-muted">
            {t.copyNone}
          </p>
        ) : (
          <>
            <SelectField
              data-focus="from"
              label={t.copyFrom}
              value={from}
              disabled={!others}
              onChange={(event) => setFrom(event.target.value)}
            >
              <option value="">{t.copyChoose}</option>
              {others?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </SelectField>
            <Button variant="secondary" type="submit" disabled={!from} loading={busy === "copy"} loadingLabel={t.copying} className="self-start">
              {t.copyAction}
            </Button>
          </>
        )}
      </form>

      <ConfirmDialog
        open={deleting !== null}
        title={deleting ? fill(t.deleteGroupTitle, { name: groupName(deleting.group, names) }) : ""}
        confirmLabel={t.deleteGroupConfirm}
        cancelLabel={t.cancel}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && void remove(deleting)}
      >
        {deleting?.count === 0 && <p>{t.deleteGroupEmpty}</p>}
        {deleting && deleting.count > 0 && (
          <div className="flex flex-col gap-3">
            <p className="font-medium">
              {deleting.count === 1 ? t.deleteGroupOne : fill(t.deleteGroupOther, { n: deleting.count })}
            </p>
            <SelectField
              label={t.moveTo}
              value={deleting.moveTo}
              onChange={(event) => setDeleting({ ...deleting, moveTo: event.target.value })}
            >
              {groups
                .filter((g) => g.id !== deleting.group.id)
                .map((g) => (
                  <option key={g.id} value={g.id}>
                    {groupName(g, names)}
                  </option>
                ))}
            </SelectField>
            <p>{t.deleteGroupValues}</p>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
