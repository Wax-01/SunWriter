import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import "./landing.css";

// Pie: qué es SunWriter, el idioma y los nombres de las páginas legales, que todavía no existen: van como texto.
export function LandingFooter({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const t = dict.landing.footer;
  return (
    <footer className="landing landing-night landing-footer">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-8 border-t border-divider px-4 py-10 sm:px-6 md:flex-row md:justify-between">
        <div className="max-w-md">
          <h2 className="font-semibold">{t.about}</h2>
          <p className="mt-2 text-text-muted">{t.aboutBody}</p>
        </div>
        <div className="flex flex-col gap-4 md:items-end">
          <LanguageSwitcher current={lang} dict={dict.nav} />
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-text-muted">
            {[t.terms, t.privacy, t.cookies, t.contact].map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
