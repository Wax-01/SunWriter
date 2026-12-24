"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { parseBackupCode, parseTotpCode } from "@/lib/auth/backup-codes";
import type { SecondFactorMethod } from "@/lib/auth/login-flow";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { FormShell } from "../FormShell";
import { TextField } from "../TextField";

type SecondFactorFormProps = {
  dict: Dictionary["auth"];
  errors: Dictionary["errors"];
  method: SecondFactorMethod;
  /** El último rechazo del servidor. */
  error: ApiError | null;
  pending: boolean;
  cancelling: boolean;
  onSubmit: (code: string) => void;
  onMethod: (method: SecondFactorMethod) => void;
  onCancel: () => void;
};

/** Errores que hablan del código escrito: van en el campo. Los demás, arriba. */
const CODE_ERRORS = ["invalid_code", "code_reused", "invalid_input"];

export function SecondFactorForm({
  dict, errors, method, error, pending, cancelling, onSubmit, onMethod, onCancel,
}: SecondFactorFormProps) {
  const t = dict.secondFactor;
  const backup = method === "backup";
  const [formatError, setFormatError] = useState<{ text: string } | null>(null);
  const form = useRef<HTMLFormElement>(null);

  // El foco va al código al entrar, al cambiar de método y tras cada rechazo.
  useEffect(() => {
    (form.current?.elements.namedItem("code") as HTMLInputElement | null)?.focus();
  }, [method, error, formatError]);

  // Next conserva oculta la página: el código escrito no se queda en ella.
  useEffect(() => {
    const current = form.current;
    return () => current?.reset();
  }, [method]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || cancelling) return;
    const input = String(new FormData(event.currentTarget).get("code") ?? "");
    const code = backup ? parseBackupCode(input) : parseTotpCode(input);
    if (!code) return setFormatError({ text: backup ? t.backupFormat : t.codeFormat });
    setFormatError(null);
    onSubmit(code);
  }

  const translated = error && translateApiError(errors, error).message;
  const onField = error !== null && CODE_ERRORS.includes(error.code);
  const fieldError = formatError?.text ?? (onField ? translated! : undefined);
  const link = "min-h-10 self-start rounded-control text-accent underline underline-offset-4 hover:text-accent-hover disabled:text-disabled-text";

  return (
    <FormShell
      title={t.title}
      summary={<FormMessage>{translated && !onField && !formatError && <p>{translated}</p>}</FormMessage>}
    >
      <p>{backup ? t.backupIntro : t.intro}</p>
      <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-5">
        <TextField
          // Cada método, su campo: no se arrastra lo escrito en el otro.
          key={method}
          name="code"
          label={backup ? t.backupLabel : t.codeLabel}
          autoComplete={backup ? "off" : "one-time-code"}
          inputMode={backup ? "text" : "numeric"}
          autoCapitalize={backup ? "characters" : "none"}
          spellCheck={false}
          error={fieldError}
          readOnly={pending}
        />
        <Button type="submit" loading={pending} loadingLabel={t.submitting}>
          {t.submit}
        </Button>
      </form>
      <button
        type="button"
        className={link}
        disabled={pending || cancelling}
        onClick={() => {
          setFormatError(null);
          onMethod(backup ? "totp" : "backup");
        }}
      >
        {backup ? t.useApp : t.useBackup}
      </button>
      <button type="button" className={link} disabled={pending || cancelling} onClick={onCancel}>
        {cancelling ? t.cancelling : t.cancel}
      </button>
    </FormShell>
  );
}
