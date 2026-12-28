"use client";

import { useEffect, useSyncExternalStore } from "react";
import Link from "next/link";
import { Info } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill, formatDayTime } from "@/i18n/format";
import { getDraftStore } from "@/components/editor/session";
import { rememberDemoIfFree } from "@/lib/demo/pending";

type DemoNoticeProps = { lang: Locale; userId: string; expiresAt: string; dict: Dictionary["demo"] };

const never = () => () => {};

// El aviso de cuenta temporal de la biblioteca y del editor: una línea (dos o más si la ventana es estrecha), en el
// flujo de la página para no tapar el texto.
export function DemoNotice({ lang, userId, expiresAt, dict }: DemoNoticeProps) {
  // La hora local solo la sabe el navegador: en el servidor queda el hueco.
  const when = useSyncExternalStore(never, () => formatDayTime(new Date(expiresAt), lang), () => "…");

  // Para encontrar después el texto que quede sin guardar.
  useEffect(() => void rememberDemoIfFree(() => window.localStorage, getDraftStore(), userId), [userId]);

  return (
    <p className="flex items-start gap-2 text-sm text-text">
      <Info aria-hidden="true" weight="regular" size={18} className="mt-px shrink-0 text-text-muted" />
      <span>
        <time dateTime={expiresAt}>{fill(dict.notice, { when })}</time>{" "}
        <Link href={`/${lang}/register`} className="inline-block min-h-6 font-medium text-accent underline underline-offset-4">
          {dict.noticeAccount}
        </Link>{" "}
        {dict.noticeNoTransfer}
      </span>
    </p>
  );
}
