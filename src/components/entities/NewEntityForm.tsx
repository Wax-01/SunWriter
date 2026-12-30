"use client";

import { useLayoutEffect, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { entityFieldErrors, translateEntityError } from "@/i18n/entity-errors";
import { outcomeUnknown } from "@/lib/api/client";
import { entityEditApi } from "@/lib/entities/client";
import { groupName } from "@/lib/entities/groups";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { SelectField } from "../SelectField";
import { TextField } from "../TextField";
import { useGroups } from "./use-groups";

type Props = {
  lang: Locale;
  projectId: string;
  dict: Dictionary["entities"];
  errors: Dictionary["errors"];
};

export function NewEntityForm({ lang, projectId, dict, errors }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  // `?group=` trae el grupo ya elegido (lo pone el panel de fichas del editor). Solo vale al montar: Next conserva
  // esta página oculta y entrega también los parámetros de otras, como el filtro de la lista.
  const param = useSearchParams().get("group");
  const [groupId, setGroupId] = useState(param);
  const [typeId, setTypeId] = useState("");
  const { groups, error: groupsError, reload } = useGroups(projectId);
  // Sin elección, o con un grupo que no es de este libro: el primero.
  const group = groups?.find((g) => g.id === groupId) ?? groups?.[0];
  const [submitting, setSubmitting] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [fieldError, setFieldError] = useState<string>();
  const [message, setMessage] = useState<string | null>(null);
  /** No se supo si la anterior se creó: antes de repetir hay que mirar la lista. */
  const [unsure, setUnsure] = useState(false);
  /** Aviso con enlace a la lista, o null. */
  const [checkList, setCheckList] = useState<string | null>(null);
  const pending = submitting || navigating;
  const list = `/${lang}/projects/${projectId}/entities`;

  // Next conserva la página oculta: al volver no quedan avisos de antes.
  useLayoutEffect(
    () => () => {
      setMessage(null);
      setFieldError(undefined);
    },
    [],
  );

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !group) return;
    const input = event.currentTarget.elements.namedItem("name") as HTMLInputElement;
    setMessage(null);
    setCheckList(null);
    if (!name.trim()) {
      setFieldError(dict.nameRequired);
      input.focus();
      return;
    }
    setFieldError(undefined);
    setSubmitting(true);
    if (unsure) {
      const listed = await entityEditApi.list(projectId);
      setSubmitting(false);
      if (!listed.ok) return setMessage(translateEntityError(errors, listed.error));
      setUnsure(false);
      return setCheckList(dict.checkFirst);
    }
    // Un tipo que ya no está en el grupo cuenta como sin tipo.
    const type = group.types.some((x) => x.id === typeId) ? typeId : null;
    const result = await entityEditApi.create(projectId, group.id, name.trim(), type);
    setSubmitting(false);
    if (!result.ok) {
      if (outcomeUnknown(result.error)) {
        setUnsure(true);
        setCheckList(dict.unsureCreate);
      } else void reload(); // el grupo o el tipo pudieron borrarse
      setFieldError(entityFieldErrors(errors, result.error).name);
      return setMessage(translateEntityError(errors, result.error));
    }
    setName("");
    startNavigation(() => router.push(`${list}/${result.data.id}`));
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={dict.newTitle} className="flex flex-col gap-4">
      <TextField
        name="name"
        label={dict.nameLabel}
        value={name}
        onChange={(event) => setName(event.target.value)}
        maxLength={200}
        autoComplete="off"
        error={fieldError}
        readOnly={pending}
      />
      <SelectField
        label={dict.groupLabel}
        value={group?.id ?? ""}
        disabled={!groups || pending}
        onChange={(event) => {
          setGroupId(event.target.value);
          setTypeId("");
        }}
      >
        {!groups && <option value="">{dict.loading}</option>}
        {groups?.map((g) => (
          <option key={g.id} value={g.id}>
            {groupName(g, dict)}
          </option>
        ))}
      </SelectField>
      {group && group.types.length > 0 && (
        <SelectField label={dict.typeLabel} value={typeId} disabled={pending} onChange={(event) => setTypeId(event.target.value)}>
          <option value="">{dict.noType}</option>
          {group.types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </SelectField>
      )}
      {!groups && groupsError && (
        <div className="flex flex-col items-start gap-2">
          <p role="alert">{translateEntityError(errors, groupsError)}</p>
          <Button variant="secondary" onClick={() => void reload()}>
            {dict.retry}
          </Button>
        </div>
      )}
      <Button type="submit" loading={pending} loadingLabel={dict.creating} disabled={!group}>
        {dict.create}
      </Button>
      <FormMessage>{message && <p>{message}</p>}</FormMessage>
      <FormMessage kind="info">
        {checkList && (
          <p>
            {checkList}{" "}
            <Link href={list} className="font-medium text-accent underline underline-offset-4">
              {dict.backToList}
            </Link>
          </p>
        )}
      </FormMessage>
    </form>
  );
}
