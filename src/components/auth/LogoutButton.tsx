"use client";

import { useState } from "react";
import { announceSignOut, closeSession, currentRegistry, getDraftStore, getTabId } from "@/components/editor/session";
import { translateApiError } from "@/i18n/auth-errors";
import { fill } from "@/i18n/format";
import { forgetDemo } from "@/lib/demo/pending";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { logoutRequest } from "@/lib/auth/client";
import { clearDrafts, savePendingForLogout } from "@/lib/editor/autosave";
import { liveTabs, TIMED_OUT, within } from "@/lib/editor/drafts";
import { manuscriptApi } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { ConfirmDialog } from "../ConfirmDialog";
import { FormMessage } from "../FormMessage";

type LogoutButtonProps = { lang: Locale; userId: string; isDemo: boolean; dict: Dictionary["projects"]; errors: Dictionary["errors"] };

// Antes de salir se guarda lo pendiente; si algo no se pudo, la persona elige. Al salir se borran las copias locales.
export function LogoutButton({ lang, userId, isDemo, dict, errors }: LogoutButtonProps) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  /** Lo que impide salir sin preguntar. */
  const [warning, setWarning] = useState<{ unsaved: number; unread: boolean } | null>(null);
  const [notCleared, setNotCleared] = useState(false);
  /** A una demo no se vuelve a entrar: antes de todo se confirma. */
  const [askingDemo, setAskingDemo] = useState(false);

  // Recarga completa: borra todo el estado del navegador (también la página de este usuario, que Next conservaría
  // oculta). El botón sigue en "cerrando" hasta que carga el ingreso.
  // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa a propósito (ver arriba)
  const leave = () => window.location.assign(`/${lang}/login`);

  async function clear() {
    if (await clearDrafts(getDraftStore(), userId)) {
      forgetDemo(() => window.localStorage, userId);
      return leave();
    }
    setPending(false);
    setNotCleared(true);
  }

  async function logout() {
    const result = await logoutRequest();
    if (result.ok) {
      announceSignOut(userId); // las demás pestañas dejan de escribir copias antes de borrarlas
      closeSession();
      await new Promise((resolve) => setTimeout(resolve, 200));
      return clear();
    }
    setPending(false);
    setMessage(translateApiError(errors, result.error).message);
  }

  async function start() {
    setPending(true);
    setMessage(null);
    const live = await within(liveTabs()).catch((): typeof TIMED_OUT => TIMED_OUT);
    const found = await savePendingForLogout({
      userId,
      tabId: getTabId(),
      registry: currentRegistry(),
      api: manuscriptApi,
      drafts: getDraftStore(),
      liveTabs: live === TIMED_OUT ? null : live,
    });
    if (found.unsaved > 0 || found.unread) {
      setPending(false);
      setWarning(found);
      return;
    }
    await logout();
  }

  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" onClick={() => (isDemo ? setAskingDemo(true) : void start())} loading={pending} loadingLabel={dict.loggingOut}>
        {dict.logout}
      </Button>
      <FormMessage>{message && <p>{message}</p>}</FormMessage>
      <ConfirmDialog
        open={askingDemo}
        title={dict.demoLogoutTitle}
        confirmLabel={dict.demoLogoutConfirm}
        cancelLabel={dict.stay}
        onCancel={() => setAskingDemo(false)}
        onConfirm={() => {
          setAskingDemo(false);
          void start();
        }}
      >
        <p>{dict.demoLogoutBody}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={warning !== null}
        title={warning?.unread ? dict.unreadTitle : dict.unsavedTitle}
        confirmLabel={warning?.unread ? dict.logoutUnread : dict.logoutAnyway}
        cancelLabel={dict.stay}
        onCancel={() => setWarning(null)}
        onConfirm={() => {
          setWarning(null);
          setPending(true);
          void logout();
        }}
      >
        <p>{warning?.unread ? dict.unreadBody : fill(dict.unsavedBody, { n: warning?.unsaved ?? 0 })}</p>
      </ConfirmDialog>
      <ConfirmDialog
        open={notCleared}
        title={dict.notClearedTitle}
        confirmLabel={dict.retryClear}
        cancelLabel={dict.goToLogin}
        onCancel={leave}
        onConfirm={() => {
          setNotCleared(false);
          setPending(true);
          void clear();
        }}
      >
        <p>{dict.notClearedBody}</p>
      </ConfirmDialog>
    </div>
  );
}
