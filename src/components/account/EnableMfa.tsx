"use client";

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { backupCodesText, parseTotpCode } from "@/lib/auth/backup-codes";
import { activateRequest, enrollRequest } from "@/lib/auth/client";
import { Button } from "../Button";
import { copyText, downloadText } from "../clipboard";
import { FormMessage } from "../FormMessage";
import { useLeaveWarning } from "../leave-guard";
import { TextField } from "../TextField";
import { QrCode } from "./QrCode";
import { leftIfSessionLost } from "./session-lost";

type EnableMfaProps = {
  lang: Locale;
  email: string;
  dict: Dictionary["account"];
  errors: Dictionary["errors"];
  onStart: () => void;
  /** El estado mostrado ya no es el del servidor. */
  onStale: () => void;
  /** Quedó activada: se muestran los códigos de respaldo. */
  onCodes: () => void;
  /** Los códigos ya están guardados. */
  onActivated: () => void;
};

// Activar el 2FA: clave y QR → código de confirmación → códigos de respaldo, que se muestran una sola vez.
// El secreto y los códigos viven solo en el estado de este componente.
export function EnableMfa({ lang, email, dict, errors, onStart, onStale, onCodes, onActivated }: EnableMfaProps) {
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [codeError, setCodeError] = useState<string>();
  const [savedError, setSavedError] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  /** Cambia al borrar: una respuesta pedida antes no se muestra. */
  const generation = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  const intro = useRef<HTMLParagraphElement>(null);
  /** La persona ya cambió de paso: solo entonces se le lleva el foco. */
  const moved = useRef(false);
  const codeForm = useRef<HTMLFormElement>(null);
  const savedBox = useRef<HTMLInputElement>(null);

  const errorMessage = useRef<HTMLDivElement>(null);

  // Salir con la confirmación en curso puede dejar el 2FA activo sin haber visto los códigos.
  useLeaveWarning((pending && setup !== null) || (codes !== null && !saved));

  function wipe() {
    generation.current++;
    setSetup(null);
    setCodes(null);
    setSaved(false);
    setPending(false);
    setError(null);
    setCodeError(undefined);
    setSavedError(false);
    setCopied(null);
    codeForm.current?.reset();
  }

  // Al ocultar la página (Next la conserva) o abandonarla, el secreto y los códigos se borran de la memoria.
  useLayoutEffect(() => {
    window.addEventListener("pagehide", wipe);
    return () => {
      window.removeEventListener("pagehide", wipe);
      wipe();
    };
    // `wipe` solo usa referencias y funciones de estado, que no cambian.
  }, []);

  // Cada paso lleva el foco a su comienzo: el botón pulsado ya no está.
  const step = codes ? "codes" : setup ? "scan" : "idle";
  useEffect(() => {
    if (moved.current) (step === "idle" ? intro.current : heading.current)?.focus();
  }, [step]);

  // El botón deshabilitado durante la espera pierde el foco: pasa al mensaje que dice qué falló.
  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  function failed(failure: ApiError) {
    if (leftIfSessionLost(failure, lang)) return;
    if (failure.code === "mfa_already_active") {
      wipe();
      return onStale();
    }
    if (failure.code === "invalid_code" || failure.code === "code_reused") {
      return setCodeError(translateApiError(errors, failure).message);
    }
    if (failure.code === "mfa_not_pending") {
      wipe();
      onStale(); // puede haberse activado con una respuesta que no llegó
    }
    setError(failure);
  }

  async function start() {
    onStart();
    moved.current = true;
    setError(null);
    setPending(true);
    const at = generation.current;
    const result = await enrollRequest();
    if (at !== generation.current) return;
    setPending(false);
    if (!result.ok) return failed(result.error);
    setSetup(result.data);
  }

  async function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = event.currentTarget.elements.namedItem("code") as HTMLInputElement;
    const code = parseTotpCode(input.value);
    setError(null);
    if (!code) {
      setCodeError(dict.codeFormat);
      return input.focus();
    }
    setCodeError(undefined);
    setPending(true);
    const at = generation.current;
    const result = await activateRequest(code);
    if (at !== generation.current) return;
    setPending(false);
    if (!result.ok) {
      input.focus();
      return failed(result.error);
    }
    setSetup(null);
    setCopied(null);
    setCodes(result.data.backupCodes);
    onCodes();
  }

  async function copy(text: string) {
    const at = generation.current;
    const ok = await copyText(text);
    if (at === generation.current) setCopied(ok);
  }

  function close() {
    if (!saved) {
      setSavedError(true);
      return savedBox.current?.focus();
    }
    wipe();
    onActivated();
  }

  const title = "rounded-control font-semibold";
  const copyStatus = (
    <p role="status" className="text-sm">
      {copied === null ? "" : copied ? dict.copied : dict.copyFailed}
    </p>
  );

  return (
    <div className="flex flex-col gap-4">
      <FormMessage ref={errorMessage}>{error && <p>{translateApiError(errors, error).message}</p>}</FormMessage>

      {step === "idle" && (
        <>
          <p ref={intro} tabIndex={-1} className="rounded-control">
            {dict.intro}
          </p>
          <Button className="self-start" onClick={() => void start()} loading={pending} loadingLabel={dict.activating}>
            {dict.activate}
          </Button>
        </>
      )}

      {setup && !codes && (
        <>
          <h3 ref={heading} tabIndex={-1} className={title}>
            {dict.scanTitle}
          </h3>
          <p>{dict.scanBody}</p>
          <QrCode uri={setup.otpauthUri} label={dict.qrLabel} />
          <div className="flex flex-col gap-2">
            <p className="text-sm text-text-muted">{dict.secretLabel}</p>
            <p className="rounded-control border border-border bg-sheet p-3 font-mono break-all select-all">{setup.secret}</p>
            <Button variant="secondary" className="self-start" onClick={() => void copy(setup.secret)}>
              {dict.copySecret}
            </Button>
            {copyStatus}
          </div>
          <form ref={codeForm} onSubmit={confirm} noValidate className="flex flex-col gap-4">
            <TextField
              name="code"
              label={dict.codeLabel}
              autoComplete="one-time-code"
              inputMode="numeric"
              error={codeError}
              readOnly={pending}
            />
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={pending} loadingLabel={dict.confirming}>
                {dict.confirmCode}
              </Button>
              <Button variant="secondary" onClick={wipe} disabled={pending}>
                {dict.cancel}
              </Button>
            </div>
          </form>
        </>
      )}

      {codes && (
        <>
          <h3 ref={heading} tabIndex={-1} className={title}>
            {dict.codesTitle}
          </h3>
          <p>{dict.codesBody}</p>
          <ul className="grid grid-cols-2 gap-2 rounded-control border border-border bg-sheet p-3 font-mono select-all">
            {codes.map((code) => (
              <li key={code}>{code}</li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={() => void copy(codes.join("\n"))}>
              {dict.copyCodes}
            </Button>
            <Button variant="secondary" onClick={() => downloadText(dict.codesFile, backupCodesText(codes, dict.codesFileTitle, email))}>
              {dict.downloadCodes}
            </Button>
          </div>
          {copyStatus}
          <div className="flex flex-col gap-1">
            <label className="flex min-h-10 items-center gap-2">
              <input
                ref={savedBox}
                type="checkbox"
                checked={saved}
                aria-invalid={savedError || undefined}
                aria-describedby={savedError ? "codes-saved-error" : undefined}
                onChange={(event) => {
                  setSaved(event.target.checked);
                  setSavedError(false);
                }}
                className="size-6"
              />
              {dict.savedCheck}
            </label>
            {savedError && (
              <p id="codes-saved-error" role="alert" className="text-sm text-error">
                {dict.savedRequired}
              </p>
            )}
          </div>
          <Button className="self-start" onClick={close}>
            {dict.close}
          </Button>
        </>
      )}
    </div>
  );
}
