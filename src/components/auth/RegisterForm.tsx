"use client";

import { useState, useTransition, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { translateApiError, type AuthField } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { registerRequest } from "@/lib/auth/client";
import { validateRegister } from "@/lib/auth/validation";
import { Button } from "../Button";
import { leaveDemo } from "../demo/leave";
import { FormMessage } from "../FormMessage";
import { FormShell } from "../FormShell";
import { PasswordField } from "../PasswordField";
import { TextField } from "../TextField";
import { useFormErrors } from "./useFormErrors";

const order: readonly AuthField[] = ["name", "email", "password"];

type RegisterFormProps = {
  lang: Locale;
  dict: Dictionary["auth"];
  errors: Dictionary["errors"];
  /** La demo desde la que se registra, para borrar sus copias de este navegador. */
  demoUserId: string | null;
};

export function RegisterForm({ lang, dict, errors, demoUserId }: RegisterFormProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  // La navegación va en una transición: al terminar, el estado "enviando" se apaga solo. Con Cache Components Next
  // conserva la página anterior oculta, y si el estado quedara en "enviando" el formulario volvería bloqueado.
  const [navigating, startNavigation] = useTransition();
  const pending = submitting || navigating;
  const { state, fail, reset, summaryRef, formRef } = useFormErrors(order);
  const t = dict.register;
  const labels: Record<AuthField, string> = { name: t.nameLabel, email: t.emailLabel, password: t.passwordLabel };

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const data = new FormData(event.currentTarget);
    const values = {
      name: String(data.get("name") ?? ""),
      email: String(data.get("email") ?? ""),
      password: String(data.get("password") ?? ""),
    };

    const invalid = validateRegister(values);
    if (Object.keys(invalid).length > 0) {
      const fieldErrors = Object.fromEntries(
        Object.entries(invalid).map(([field, key]) => [field, errors.validation[key]]),
      );
      fail({ fieldErrors, message: null });
      return;
    }

    setSubmitting(true);
    const result = await registerRequest({ name: values.name.trim(), email: values.email.trim(), password: values.password });
    if (result.ok) {
      // Se vacía el formulario (no deben quedar datos ni la contraseña en una página conservada) y se navega.
      formRef.current?.reset();
      reset();
      // Desde una demo se recarga la página entera; el botón sigue en «enviando» hasta entonces.
      if (demoUserId) return leaveDemo(demoUserId, `/${lang}/projects`);
      setSubmitting(false);
      startNavigation(() => router.replace(`/${lang}/projects`));
      return;
    }
    setSubmitting(false);
    const translated = translateApiError(errors, result.error);
    if (result.error.code === "email_taken") {
      // El correo repetido es un error del campo: se marca, se asocia y recibe el foco.
      fail({ fieldErrors: { ...translated.fieldErrors, email: translated.message }, message: null });
      return;
    }
    fail({ fieldErrors: translated.fieldErrors, message: translated.message });
  }

  const listed = order.filter((f) => state.fieldErrors[f]);
  const summary = (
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
          {t.hasAccount}{" "}
          <Link href={`/${lang}/login`} className="inline-block py-2 font-medium text-accent underline underline-offset-4 hover:text-accent-hover">
            {t.loginLink}
          </Link>
        </>
      }
    >
      <form ref={formRef} onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
        <TextField name="name" label={t.nameLabel} autoComplete="name" error={state.fieldErrors.name} readOnly={pending} />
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
          hint={t.passwordHint}
          autoComplete="new-password"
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
