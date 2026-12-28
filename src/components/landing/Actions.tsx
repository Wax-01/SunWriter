import { ButtonLink } from "@/components/Button";
import { DemoButton } from "@/components/demo/DemoButton";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";

// Las dos entradas, al principio y al final: «Crear cuenta» es la principal y «Probar la demo», la secundaria.
export function Actions({ lang, dict, centered = false }: { lang: Locale; dict: Dictionary; centered?: boolean }) {
  return (
    <div className={`flex flex-col gap-1 ${centered ? "items-center text-center" : "items-start"}`}>
      <div className={`landing-actions flex w-full flex-wrap items-start gap-3 ${centered ? "justify-center" : ""}`}>
        <ButtonLink href={`/${lang}/register`}>{dict.landing.register}</ButtonLink>
        <DemoButton lang={lang} dict={dict.demo} errors={dict.errors} label={dict.demo.start} />
      </div>
      <p className="text-sm text-text-muted">{dict.landing.demoNote}</p>
    </div>
  );
}
