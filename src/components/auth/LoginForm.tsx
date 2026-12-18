"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { translateApiError, type AuthField } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { loginRequest, logoutRequest } from "@/lib/auth/client";
import { validateLogin } from "@/lib/auth/validation";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";
import { FormShell } from "../FormShell";
import { PasswordField } from "../PasswordField";
import { TextField } from "../TextField";
import { useFormErrors } from "./useFormErrors";

const order: readonly AuthField[] = ["email", "password"];

export function LoginForm({ lang, dict, errors }: { lang: Locale; dict: Dictionary["auth"]; errors: Dictionary["errors"] }) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  // La navegación va en una transición: al terminar, el estado "enviando" se apaga solo. Con Cache Components Next
  // conserva la página anterior oculta, y si el estado quedara en "enviando" el formulario volvería bloqueado.
  const [navigating, startNavigation] = useTransition();
  const pending = submitting || navigating;
  const { state, fail, reset, summaryRef, formRef } = useFormErrors(order);
  const t = dict.login;
  const labels: Record<string, string> = { email: t.emailLabel, password: t.passwordLabel };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const values = { email: String(data.get("email") ?? ""), password: String(data.get("password") ?? "") };

    const invalid = validateLogin(values);
    if (Object.keys(invalid).length > 0) {
      const fieldErrors = Object.fromEntries(
        Object.entries(invalid).map(([field, key]) => [field, errors.validation[key]]),
      );
      fail({ fieldErrors, message: null, notice: false });
      return;
    }

    setSubmitting(true);
    const result = await loginRequest({ email: values.email.trim(), password: values.password });
    if (result.ok && result.data.stage === "full") {
      // Se vacía el formulario (no deben quedar datos ni la contraseña en una página conservada) y se navega.
      formRef.current?.reset();
      reset();
      setSubmitting(false);
      startNavigation(() => router.replace(`/${lang}/projects`));
      return;
    }
    if (result.ok) {
      // Cuenta con 2FA: el segundo paso todavía no existe. Se cierra la sesión intermedia y se avisa.
      await logoutRequest();
      const password = formRef.current?.elements.namedItem("password");
      if (password instanceof HTMLInputElement) password.value = "";
      setSubmitting(false);
      fail({ fieldErrors: {}, message: null, notice: true });
      return;
    }
    setSubmitting(false);
    const translated = translateApiError(errors, result.error);
    fail({ fieldErrors: translated.fieldErrors, message: translated.message, notice: false });
  }

  const listed = order.filter((f) => state.fieldErrors[f]);
  const summary = state.notice ? (
    <FormMessage ref={summaryRef} kind="info" title={dict.mfaPending.title}>
      <p>{dict.mfaPending.body}</p>
    </FormMessage>
  ) : (
    <FormMessage ref={summaryRef} title={state.message || listed.length ? dict.errorSummaryTitle : undefined}>
      {state.message && <p>{state.message}</p>}
      {listed.length > 0 && (
        <ul className="list-disc pl-5">
          {listed.map((f) => (
            <li key={f}>
              {labels[f]}: {state.fieldErrors[f]}
            </li>
          ))}
        </ul>
      )}
    </FormMessage>
  );

  return (
    <FormShell
      title={t.title}
      summary={summary}
      footer={
        <>
          {t.noAccount}{" "}
          <Link href={`/${lang}/register`} className="inline-block py-2 font-medium text-accent underline underline-offset-4 hover:text-accent-hover">
            {t.registerLink}
          </Link>
        </>
      }
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <TextField
          name="email"
          type="email"
          inputMode="email"
          label={t.emailLabel}
          autoComplete="email"
          autoCapitalize="none"
          spellCheck={false}
          error={state.fieldErrors.email}
          readOnly={pending}
        />
        <PasswordField
          name="password"
          label={t.passwordLabel}
          autoComplete="current-password"
          showLabel={dict.showPassword}
          hideLabel={dict.hidePassword}
          error={state.fieldErrors.password}
          readOnly={pending}
        />
        <Button type="submit" loading={pending} loadingLabel={t.submitting}>
          {t.submit}
        </Button>
      </form>
    </FormShell>
  );
}
