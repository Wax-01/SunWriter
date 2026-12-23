"use client";

import { usePathname } from "next/navigation";
import { locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";

/** Misma página en otro idioma: cambia solo el primer segmento de la ruta. */
export const pathForLocale = (pathname: string, locale: Locale) => pathname.replace(/^\/[^/]*/, `/${locale}`);

// Enlaces normales (`<a hreflang>`): funcionan sin JavaScript. Al cargar la página, el proxy recuerda el idioma en una cookie.
export function LanguageSwitcher({ current, dict }: { current: Locale; dict: Dictionary["nav"] }) {
  const pathname = usePathname();
  return (
    <nav aria-label={dict.languageLabel}>
      <ul className="flex items-center gap-1">
        {locales.map((locale) => (
          <li key={locale}>
            <a
              href={pathForLocale(pathname, locale)}
              // Se conservan los parámetros (por ejemplo, la escena abierta). Se leen al pulsar: con useSearchParams
              // las páginas estáticas dejarían de prerenderizarse.
              onClick={(event) => {
                event.currentTarget.href = pathForLocale(pathname, locale) + window.location.search;
              }}
              hrefLang={locale}
              lang={locale}
              aria-current={locale === current ? "true" : undefined}
              className="inline-flex min-h-10 min-w-10 items-center justify-center rounded-control px-2.5 text-sm transition-colors duration-(--duration-state) ease-(--ease-state) hover:bg-sheet active:bg-divider aria-[current=true]:bg-sheet aria-[current=true]:font-semibold aria-[current=true]:underline aria-[current=true]:underline-offset-4"
            >
              {dict.languageNames[locale]}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
