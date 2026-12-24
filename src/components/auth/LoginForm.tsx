"use client";

import { useEffect, useReducer, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { translateApiError, type ApiError, type AuthField } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { loginRequest, logoutRequest, verifyRequest } from "@/lib/auth/client";
import { initialLoginState, loginReducer } from "@/lib/auth/login-flow";
import { validateLogin } from "@/lib/auth/validation";
import { Button } from "../Button";
import { leaveDemo } from "../demo/leave";
import { FormMessage } from "../FormMessage";
import { FormShell } from "../FormShell";
import { PasswordField } from "../PasswordField";
import { TextField } from "../TextField";
import { SecondFactorForm } from "./SecondFactorForm";
import { useFormErrors } from "./useFormErrors";

const order: readonly AuthField[] = ["email", "password"];

type LoginFormProps = {
  lang: Locale;
  dict: Dictionary["auth"];
  errors: Dictionary["errors"];
  /** Adónde se va al entrar: la página pedida o la biblioteca. */
  destination: string;
  /** La demo desde la que se ingresa, para borrar sus copias de este navegador. */
  demoUserId: string | null;
  /** La sesión ya pasó la contraseña y espera el segundo factor (se recargó la página). */
  mfaPending: boolean;
  /** Lo que hay que leer antes del formulario; va debajo del título. */
  notice?: ReactNode;
};

export function LoginForm({ lang, dict, errors, destination, demoUserId, mfaPending, notice }: LoginFormProps) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // La navegación va en una transición: al terminar, el estado "enviando" se apaga solo. Con Cache Components Next
  // conserva la página anterior oculta, y si el estado quedara en "enviando" el formulario volvería bloqueado.
  const [navigating, startNavigation] = useTransition();
  const pending = submitting || navigating;
  const { state, fail, reset, summaryRef, formRef } = useFormErrors(order);
  const [flow, dispatch] = useReducer(loginReducer, mfaPending, initialLoginState);
  const t = dict.login;
  const labels: Record<string, string> = { email: t.emailLabel, password: t.passwordLabel };

  /** Se canceló el segundo paso: el foco vuelve al formulario de contraseña. */
  const cancelled = useRef(false);
  useEffect(() => {
    if (!cancelled.current || flow.step !== "password") return;
    cancelled.current = false;
    (formRef.current?.elements.namedItem("email") as HTMLInputElement | null)?.focus();
  }, [flow.step, formRef]);

  function enter() {
    // Se vacía el formulario (no deben quedar datos ni la contraseña en una página conservada) y se navega.
    formRef.current?.reset();
    reset();
    // Desde una demo se recarga la página entera; el botón sigue en «enviando» hasta entonces.
    if (demoUserId) return void leaveDemo(demoUserId, destination);
    setSubmitting(false);
    dispatch({ type: "reset" });
    startNavigation(() => router.replace(destination));
  }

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
      fail({ fieldErrors, message: null });
      return;
    }

    setSubmitting(true);
    const result = await loginRequest({ email: values.email.trim(), password: values.password });
    if (!result.ok) {
      setSubmitting(false);
      dispatch({ type: "password_rejected", error: result.error });
      const translated = translateApiError(errors, result.error);
      fail({ fieldErrors: translated.fieldErrors, message: translated.message });
      return;
    }
    if (result.data.stage === "full") return enter();
    formRef.current?.reset();
    reset();
    setSubmitting(false);
    dispatch({ type: "password_accepted", stage: result.data.stage });
  }

  /** La sesión intermedia ya no sirve: se vuelve a la contraseña explicando por qué. */
  function restart(error: ApiError) {
    const expired = error.code === "unauthenticated" || error.code === "demo_expired" || error.code === "mfa_not_pending";
    fail({ fieldErrors: {}, message: expired ? dict.secondFactor.expired : translateApiError(errors, error).message });
  }

  async function onCode(code: string) {
    setSubmitting(true);
    const result = await verifyRequest(flow.method, code);
    if (result.ok) return enter();
    setSubmitting(false);
    const event = { type: "code_rejected", error: result.error } as const;
    if (loginReducer(flow, event).step === "password") restart(result.error);
    dispatch(event);
  }

  async function onCancel() {
    setCancelling(true);
    const result = await logoutRequest();
    setCancelling(false);
    cancelled.current = result.ok;
    dispatch(result.ok ? { type: "cancelled" } : { type: "code_rejected", error: result.error });
  }

  if (flow.step === "second_factor") {
    return (
      <SecondFactorForm
        dict={dict}
        errors={errors}
        method={flow.method}
        error={flow.error}
        pending={pending}
        cancelling={cancelling}
        onSubmit={(code) => void onCode(code)}
        onMethod={(method) => dispatch({ type: "method_changed", method })}
        onCancel={() => void onCancel()}
      />
    );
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
      summary={
        <>
          {notice}
          {summary}
        </>
      }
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
        {demoUserId && <p className="text-sm text-text-muted">{t.leavesDemo}</p>}
        <Button type="submit" loading={pending} loadingLabel={t.submitting}>
          {t.submit}
        </Button>
      </form>
    </FormShell>
  );
}
