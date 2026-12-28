import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { ThemeToggle } from "./ThemeToggle";
import "./landing.css";

// La barra de la landing: el nombre, el botón de tema e «Ingresar». El idioma está en el pie.
export function LandingBar({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  return (
    <header className="landing landing-day landing-bar border-b border-divider">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2 sm:px-6">
        <Link href={`/${lang}`} aria-label={dict.nav.homeLabel} className="inline-flex min-h-10 items-center rounded-control text-lg font-semibold">
          {dict.common.appName}
        </Link>
        <div className="flex items-center gap-3">
          <ThemeToggle toDark={dict.landing.themeToDark} toLight={dict.landing.themeToLight} />
          <Link
            href={`/${lang}/login`}
            className="inline-flex min-h-10 items-center rounded-control px-1 text-sm font-medium text-accent underline underline-offset-4"
          >
            {dict.landing.login}
          </Link>
        </div>
      </div>
    </header>
  );
}
