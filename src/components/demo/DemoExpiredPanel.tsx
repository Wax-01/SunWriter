"use client";

import { useEffect, useState } from "react";
import { getDraftStore } from "@/components/editor/session";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { pendingDemoText, storedDemo, storedDemoSeparator } from "@/lib/demo/pending";
import { FormMessage } from "../FormMessage";
import { DemoButton } from "./DemoButton";
import { PendingText } from "./PendingText";

type DemoExpiredPanelProps = { lang: Locale; dict: Dictionary["demo"]; errors: Dictionary["errors"] };

// La demo venció: se explica, se ofrece lo que quedó sin guardar en este navegador y empezar otra.
export function DemoExpiredPanel({ lang, dict, errors }: DemoExpiredPanelProps) {
  /** undefined: leyendo; null: no se pudo. */
  const [texts, setTexts] = useState<string[] | null>();

  useEffect(() => {
    let cancelled = false;
    const userId = storedDemo(() => window.localStorage);
    const separator = userId ? storedDemoSeparator(() => window.localStorage, userId) : undefined;
    void (userId ? pendingDemoText(getDraftStore(), userId, separator) : Promise.resolve([])).then((found) => {
      if (!cancelled) setTexts(found);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <section className="flex flex-col gap-4 border-b border-divider pb-5">
      <h2 className="text-lg font-semibold">{dict.expiredTitle}</h2>
      <p>{dict.expiredBody}</p>
      {texts && texts.length > 0 && (
        <div className="flex flex-col gap-3 rounded-control border border-border bg-surface p-4">
          <h3 className="font-semibold">{dict.pendingTitle}</h3>
          <p>{dict.pendingBody}</p>
          <PendingText texts={texts} dict={dict} />
        </div>
      )}
      <FormMessage>{texts === null && <p>{dict.unreadable}</p>}</FormMessage>
      <DemoButton lang={lang} dict={dict} errors={errors} label={dict.startAnother} />
    </section>
  );
}
