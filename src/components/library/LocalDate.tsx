"use client";

import type { Locale } from "@/i18n/config";
import { fill } from "@/i18n/format";

// La fecha en la zona horaria de quien la lee (el servidor no la conoce). `suppressHydrationWarning`: el primer
// HTML lleva la del servidor y el navegador la corrige.
export function LocalDate({ date, lang, template }: { date: string; lang: Locale; template: string }) {
  const text = new Intl.DateTimeFormat(lang, { dateStyle: "medium" }).format(new Date(date));
  return (
    <time dateTime={date} suppressHydrationWarning>
      {fill(template, { date: text })}
    </time>
  );
}
