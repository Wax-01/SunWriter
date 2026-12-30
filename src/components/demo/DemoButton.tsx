"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { getDraftStore } from "@/components/editor/session";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill, formatWait } from "@/i18n/format";
import { demoRequest } from "@/lib/auth/client";
import { demoDestination } from "@/lib/demo/destination";
import { pendingDemoText, rememberDemoIfFree, storedDemo, storedDemoSeparator } from "@/lib/demo/pending";
import { manuscriptApi } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";
import { dropDemoDrafts } from "./leave";
import { PendingText } from "./PendingText";

type DemoButtonProps = { lang: Locale; dict: Dictionary["demo"]; errors: Dictionary["errors"]; label: string };

const storage = () => window.localStorage;

// Crea la demo y entra en ella. Si la demo anterior dejó texto sin guardar, se confirma antes: se borra al empezar.
export function DemoButton({ lang, dict, errors, label }: DemoButtonProps) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [asking, setAsking] = useState<{ texts: string[] | null } | null>(null);

  /** Mientras se lee el texto pendiente: el botón no se deshabilita, para que el diálogo le devuelva el foco. */
  const reading = useRef(false);
  const errorMessage = useRef<HTMLDivElement>(null);

  // El botón deshabilitado pierde el foco: si falla, pasa al mensaje que dice por qué.
  useEffect(() => {
    if (error) errorMessage.current?.focus();
  }, [error]);

  useEffect(() => {
    // Al volver con «atrás», el navegador puede restaurar la página tal como quedó, cargando.
    const restore = (event: PageTransitionEvent) => event.persisted && setPending(false);
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  async function start() {
    setPending(true);
    setError(null);
    const previous = storedDemo(storage);
    const result = await demoRequest(lang);
    if (!result.ok) {
      setError(result.error);
      setPending(false);
      return;
    }
    // Con la demo todavía vigente se devuelve la misma: sus copias no se tocan.
    const { id } = result.data.user;
    if (previous && previous !== id) await dropDemoDrafts(previous);
    // Si las copias anteriores no se borraron, se sigue recordando aquella demo.
    await rememberDemoIfFree(storage, getDraftStore(), id);
    const projects = await manuscriptApi.listProjects();
    // Recarga completa: la sesión es nueva. El botón sigue cargando hasta que la página cambia.
    window.location.assign(demoDestination(lang, projects.ok ? projects.data.projects : null));
  }

  async function onClick() {
    if (reading.current) return;
    reading.current = true;
    const previous = storedDemo(storage);
    const texts = previous ? await pendingDemoText(getDraftStore(), previous, storedDemoSeparator(storage, previous)) : [];
    reading.current = false;
    if (texts === null || texts.length > 0) {
      setAsking({ texts });
      return;
    }
    await start();
  }

  function message(failure: ApiError) {
    if (failure.code === "rate_limited") {
      return failure.retryAfterSeconds === undefined
        ? dict.rateLimitedUnknown
        : fill(dict.rateLimited, { wait: formatWait(failure.retryAfterSeconds, errors.time) });
    }
    if (failure.code === "already_authenticated") return dict.already;
    if (failure.code === "network") return dict.offline;
    return translateApiError(errors, failure).message;
  }

  return (
    <div className="flex flex-col items-start gap-3">
      <Button variant="secondary" onClick={() => void onClick()} loading={pending} loadingLabel={dict.starting}>
        {label}
      </Button>
      <p role="status" className="sr-only">
        {pending ? dict.starting : ""}
      </p>
      <FormMessage ref={errorMessage}>
        {error && <p>{message(error)}</p>}
        {error?.code === "already_authenticated" && (
          <Link href={`/${lang}/projects`} className="inline-block py-1 font-medium text-accent underline underline-offset-4">
            {dict.goToLibrary}
          </Link>
        )}
      </FormMessage>
      <ConfirmDialog
        open={asking !== null}
        title={dict.confirmTitle}
        confirmLabel={dict.confirm}
        cancelLabel={dict.cancel}
        onCancel={() => setAsking(null)}
        onConfirm={() => {
          setAsking(null);
          void start();
        }}
      >
        {asking?.texts ? (
          <div className="flex flex-col gap-3">
            <p>{dict.confirmBody}</p>
            <PendingText texts={asking.texts} dict={dict} />
          </div>
        ) : (
          <p>{dict.confirmUnread}</p>
        )}
      </ConfirmDialog>
    </div>
  );
}
