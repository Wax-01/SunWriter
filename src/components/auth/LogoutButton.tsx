"use client";

import { useState } from "react";
import { translateApiError } from "@/i18n/auth-errors";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { logoutRequest } from "@/lib/auth/client";
import { Button } from "../Button";
import { FormMessage } from "../FormMessage";

export function LogoutButton({ lang, dict, errors }: { lang: Locale; dict: Dictionary["projects"]; errors: Dictionary["errors"] }) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setMessage(null);
    const result = await logoutRequest();
    if (result.ok) {
      // Recarga completa: borra todo el estado del navegador (también la página de este usuario, que Next
      // conservaría oculta). El botón sigue en "cerrando" hasta que carga el ingreso.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga completa a propósito (ver arriba)
      window.location.assign(`/${lang}/login`);
      return;
    }
    setPending(false);
    setMessage(translateApiError(errors, result.error).message);
  }

  return (
    <div className="flex flex-col gap-3">
      <Button variant="secondary" onClick={onClick} loading={pending} loadingLabel={dict.loggingOut}>
        {dict.logout}
      </Button>
      <FormMessage>{message && <p>{message}</p>}</FormMessage>
    </div>
  );
}
