"use client";

import { useEffect, useRef, useState } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { meRequest, type MfaState } from "@/lib/auth/client";
import { BACKUP_CODE_COUNT } from "./constants";
import { DisableMfa } from "./DisableMfa";
import { EnableMfa } from "./EnableMfa";
import { FormMessage } from "../FormMessage";
import { leftIfSessionLost } from "./session-lost";

type MfaSectionProps = {
  lang: Locale;
  email: string;
  initial: MfaState;
  dict: Dictionary["account"];
  errors: Dictionary["errors"];
};

export function MfaSection({ lang, email, initial, dict, errors }: MfaSectionProps) {
  const [mfa, setMfa] = useState(initial);
  const [done, setDone] = useState<string | null>(null);
  /** Ya está activa, pero los códigos de respaldo siguen en pantalla. */
  const [showingCodes, setShowingCodes] = useState(false);
  /** Cambia para volver a pedir el estado. */
  const [version, setVersion] = useState(0);

  const doneMessage = useRef<HTMLDivElement>(null);
  /** El servidor contradijo lo que se veía: si resulta activa, hay que decirlo. */
  const stale = useRef(false);

  // Al activar o desactivar desaparece el botón que tenía el foco: pasa al mensaje que lo cuenta.
  useEffect(() => {
    if (done) doneMessage.current?.focus();
  }, [done]);

  // Next conserva esta página oculta: al volver a mostrarla se pide el estado de ahora.
  useEffect(() => {
    let cancelled = false;
    void meRequest().then((result) => {
      if (cancelled) return;
      if (!result.ok) return void leftIfSessionLost(result.error, lang);
      if (result.data.stage !== "full") return;
      setMfa(result.data.mfa);
      if (stale.current && result.data.mfa.status === "ACTIVE") setDone(dict.alreadyActive);
      stale.current = false;
    });
    return () => {
      cancelled = true;
      setDone(null);
      setShowingCodes(false);
    };
  }, [lang, version, dict]);

  const active = mfa.status === "ACTIVE";
  const refresh = () => {
    stale.current = true;
    setVersion((v) => v + 1);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Con la activación a medias el servidor dice PENDING_VERIFICATION: para la persona no está activada. */}
      <p className="font-medium">{active || showingCodes ? dict.statusOn : dict.statusOff}</p>
      <FormMessage ref={doneMessage} kind="success">{done && <p>{done}</p>}</FormMessage>
      {active ? (
        <>
          <p>{fill(dict.backupLeft, { n: mfa.backupCodesLeft })}</p>
          <p className="text-text-muted">{dict.backupRenew}</p>
          <DisableMfa
            lang={lang}
            dict={dict}
            errors={errors}
            onStale={refresh}
            onDisabled={() => {
              setMfa({ status: "NOT_ENROLLED", backupCodesLeft: 0 });
              setDone(dict.disabled);
            }}
          />
        </>
      ) : (
        <EnableMfa
          lang={lang}
          email={email}
          dict={dict}
          errors={errors}
          onStart={() => setDone(null)}
          onStale={refresh}
          onCodes={() => setShowingCodes(true)}
          onActivated={() => {
            setShowingCodes(false);
            setMfa({ status: "ACTIVE", backupCodesLeft: BACKUP_CODE_COUNT });
            setDone(dict.activated);
          }}
        />
      )}
    </div>
  );
}
