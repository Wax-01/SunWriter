import { Suspense } from "react";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { GuardedLink } from "./leave-guard";
import { ThemeSwitcher } from "./ThemeSwitcher";

// Barra mínima, visible en todas las páginas: el nombre, el selector de idioma y el de tema.
export function AppBar({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  return (
    <header className="border-b border-divider">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2">
        <GuardedLink
          href={`/${lang}`}
          leave={dict.leave}
          aria-label={dict.nav.homeLabel}
          className="heading-headline inline-flex min-h-10 items-center rounded-control text-lg font-semibold"
        >
          {dict.common.appName}
        </GuardedLink>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* En las rutas con parámetros la dirección solo se conoce al pedir la página: llega después, sin mover la barra. */}
          <Suspense fallback={<div aria-hidden="true" className="min-h-10 min-w-40" />}>
            <LanguageSwitcher current={lang} dict={dict.nav} />
          </Suspense>
          <ThemeSwitcher dict={dict.nav} />
        </div>
      </div>
    </header>
  );
}
