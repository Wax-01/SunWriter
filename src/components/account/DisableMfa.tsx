"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { disableRequest } from "@/lib/auth/client";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { PasswordField } from "../PasswordField";
import { leftIfSessionLost } from "./session-lost";

type DisableMfaProps = {
  lang: Locale;
  dict: Dictionary["account"];
  errors: Dictionary["errors"];
  onStale: () => void;
  onDisabled: () => void;
};

export function DisableMfa({ lang, dict, errors, onStale, onDisabled }: DisableMfaProps) {
  const [asking, setAsking] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [fieldError, setFieldError] = useState<string>();
  const form = useRef<HTMLFormElement>(null);

  const errorMessage = useRef<HTMLDivElement>(null);

  // El botón deshabilitado durante la espera pierde el foco: pasa al mensaje que dice qué falló.
  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  const passwordInput = () => form.current?.elements.namedItem("password") as HTMLInputElement | undefined;

  // La contraseña no se queda en la página que Next conserva oculta.
  useLayoutEffect(() => {
    const current = form.current;
    return () => {
      current?.reset();
      setAsking(false);
    };
  }, []);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    if (!passwordInput()?.value) {
      setFieldError(dict.passwordRequired);
      return passwordInput()?.focus();
    }
    setFieldError(undefined);
    setAsking(true);
  }

  async function disable() {
    setAsking(false);
    const password = passwordInput()?.value;
    if (!password) return;
    setPending(true);
    const result = await disableRequest(password);
    setPending(false);
    if (result.ok) {
      form.current?.reset();
      return onDisabled();
    }
    if (leftIfSessionLost(result.error, lang)) return;
    if (result.error.code === "mfa_not_active") return onStale();
    // El texto común habla de «correo o contraseña»; aquí solo se pidió la contraseña.
    if (result.error.code === "invalid_credentials") {
      form.current?.reset();
      setFieldError(dict.wrongPassword);
      return passwordInput()?.focus();
    }
    setError(result.error);
  }

  return (
    <form ref={form} onSubmit={submit} noValidate className="flex flex-col gap-4">
      <p>{dict.disableHint}</p>
      <FormMessage ref={errorMessage}>{error && <p>{translateApiError(errors, error).message}</p>}</FormMessage>
      <PasswordField
        name="password"
        label={dict.passwordLabel}
        autoComplete="current-password"
        showLabel={dict.showPassword}
        hideLabel={dict.hidePassword}
        error={fieldError}
        readOnly={pending}
      />
      <Button type="submit" variant="secondary" className="self-start" loading={pending} loadingLabel={dict.disabling}>
        {dict.disable}
      </Button>
      <ConfirmDialog
        open={asking}
        title={dict.disableTitle}
        confirmLabel={dict.disableConfirm}
        cancelLabel={dict.cancel}
        onCancel={() => setAsking(false)}
        onConfirm={() => void disable()}
      >
        <p>{dict.disableBody}</p>
      </ConfirmDialog>
    </form>
  );
}
