"use client";

import { useLayoutEffect, useState, type FormEvent } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateEntityError } from "@/i18n/entity-errors";
import type { ApiResult } from "@/lib/api/client";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { keepFocus } from "../keep-focus";
import { useLeaveWarning } from "../leave-guard";
import { TextField } from "../TextField";

type Props = {
  /** El nombre que se ve: el guardado o, si es el de por defecto, su traducción. */
  name: string;
  label: string;
  save: (name: string) => Promise<ApiResult<unknown>>;
  onSaved: () => void;
  dict: Dictionary["templates"];
  errors: Dictionary["errors"];
};

/** Renombrar un grupo o un tipo. Sin cambios no se envía: así un nombre por defecto se sigue traduciendo. */
export function NameForm({ name, label, save, onSaved, dict, errors }: Props) {
  const [value, setValue] = useState(name);
  const [seen, setSeen] = useState(name);
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<string>();
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const dirty = value.trim() !== name;
  useLeaveWarning(dirty);

  if (seen !== name) {
    setSeen(name);
    if (value.trim() === seen) setValue(name); // lo escrito sin guardar se conserva
  }

  useLayoutEffect(() => () => setMessage(null), []);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    setMessage(null);
    if (!value.trim()) {
      setFieldError(dict.nameRequired);
      return (event.currentTarget.elements.namedItem("name") as HTMLInputElement).focus();
    }
    setFieldError(undefined);
    if (!dirty) return;
    const restoreFocus = keepFocus();
    setSaving(true);
    const result = await save(value.trim());
    setSaving(false);
    restoreFocus();
    setMessage(result.ok ? { kind: "success", text: dict.nameSaved } : { kind: "error", text: translateEntityError(errors, result.error) });
    onSaved();
  }

  return (
    <form onSubmit={onSubmit} noValidate aria-label={label} className="flex flex-col gap-3">
      <TextField
        name="name"
        label={label}
        value={value}
        maxLength={100}
        autoComplete="off"
        readOnly={saving}
        error={fieldError}
        onChange={(event) => {
          setValue(event.target.value);
          setFieldError(undefined);
          setMessage(null);
        }}
      />
      <Button variant="secondary" type="submit" loading={saving} loadingLabel={dict.saving} className="self-start">
        {dict.saveName}
      </Button>
      <FormMessage kind={message?.kind}>{message && <p>{message.text}</p>}</FormMessage>
    </form>
  );
}
