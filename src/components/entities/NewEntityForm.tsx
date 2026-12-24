"use client";

import { useId, useLayoutEffect, useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { entityFieldErrors, translateEntityError } from "@/i18n/entity-errors";
import { outcomeUnknown } from "@/lib/api/client";
import { entityEditApi, type EntityKind } from "@/lib/entities/client";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { TextField } from "../TextField";

type Props = {
  lang: Locale;
  projectId: string;
  seriesId: string | null;
  dict: Dictionary["entities"];
  errors: Dictionary["errors"];
};

function Choice<T extends string>({ legend, value, options, onChange }: {
  legend: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="text-base font-medium">{legend}</legend>
      {options.map(([option, label]) => (
        <label key={option} className="flex min-h-9 items-center gap-2 text-base">
          <input type="radio" name={name} checked={value === option} onChange={() => onChange(option)} />
          {label}
        </label>
      ))}
    </fieldset>
  );
}

export function NewEntityForm({ lang, projectId, seriesId, dict, errors }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  // `?kind=` trae el tipo ya elegido (lo pone el panel de fichas del editor); cualquier otro valor se ignora. Solo vale
  // al montar: Next conserva esta página oculta y entrega también los parámetros de otras, como el filtro de la lista.
  const param = useSearchParams().get("kind");
  const [kind, setKind] = useState<EntityKind>(param === "place" ? "place" : "character");
  const [owner, setOwner] = useState<"book" | "series">("book");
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
    if (pending) return;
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
      const listed = await entityEditApi.listAvailable(projectId);
      setSubmitting(false);
      if (!listed.ok) return setMessage(translateEntityError(errors, listed.error));
      setUnsure(false);
      return setCheckList(dict.checkFirst);
    }
    const result = await (owner === "series" && seriesId
      ? entityEditApi.createInSeries(seriesId, kind, name.trim())
      : entityEditApi.create(projectId, kind, name.trim()));
    setSubmitting(false);
    if (!result.ok) {
      if (outcomeUnknown(result.error)) {
        setUnsure(true);
        setCheckList(dict.unsureCreate);
      }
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
      <Choice
        legend={dict.kindLabel}
        value={kind}
        options={[["character", dict.character], ["place", dict.place]]}
        onChange={setKind}
      />
      {seriesId && (
        <Choice
          legend={dict.ownerLabel}
          value={owner}
          options={[["book", dict.ownerBook], ["series", dict.ownerSeries]]}
          onChange={setOwner}
        />
      )}
      <Button type="submit" loading={pending} loadingLabel={dict.creating}>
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
