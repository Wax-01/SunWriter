"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { translateManuscriptError } from "@/i18n/manuscript-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { manuscriptApi } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { TextField } from "../TextField";

type NewProjectFormProps = { lang: Locale; dict: Dictionary["projects"]; errors: Dictionary["errors"] };

export function NewProjectForm({ lang, dict, errors }: NewProjectFormProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [navigating, startNavigation] = useTransition();
  const [fieldError, setFieldError] = useState<string>();
  const [message, setMessage] = useState<string | null>(null);
  const pending = submitting || navigating;

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    setMessage(null);
    if (!title.trim()) {
      setFieldError(dict.titleRequired);
      (form.elements.namedItem("title") as HTMLInputElement).focus();
      return;
    }
    setFieldError(undefined);
    setSubmitting(true);
    const result = await manuscriptApi.createProject(title.trim());
    setSubmitting(false);
    if (!result.ok) {
      setMessage(translateManuscriptError(errors, result.error));
      return;
    }
    // Se vacía antes de navegar: Next conserva esta página oculta.
    setTitle("");
    startNavigation(() => router.push(`/${lang}/projects/${result.data.id}`));
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={dict.newTitle} className="flex flex-col gap-3">
      <TextField
        name="title"
        label={dict.titleLabel}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={200}
        autoComplete="off"
        error={fieldError}
        readOnly={pending}
      />
      <Button type="submit" loading={pending} loadingLabel={dict.creating}>
        {dict.create}
      </Button>
      <FormMessage>{message && <p>{message}</p>}</FormMessage>
    </form>
  );
}
