import Image from "next/image";
import { CloudCheck, FileArrowDown, Lock, MagnifyingGlass, ShieldCheck, Trash } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { Actions } from "./Actions";
import { FeatureList } from "./FeatureList";
import { landingImages } from "./images";
import { MomentIcon, Separator } from "./MomentIcon";
import { NightLight } from "./NightLight";
import { Screenshot } from "./Screenshot";
import { TypedTitle } from "./TypedTitle";
import "./landing.css";

const inner = "mx-auto w-full max-w-6xl px-4 sm:px-6";

const featureIcons = {
  autosave: CloudCheck,
  trash: Trash,
  private: Lock,
  twoStep: ShieldCheck,
  export: FileArrowDown,
  search: MagnifyingGlass,
};

// «Un día de escritura» (.impeccable/surfaces/landing.md): mañana, tarde, atardecer y noche; con el tema oscuro,
// del anochecer a las 3 de la mañana. Cada momento deja libre el lugar de su ilustración, que todavía no existe.
export function LandingContent({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  return (
    <div className="landing">
      <Moments lang={lang} dict={dict} />
    </div>
  );
}

function Moments({ lang, dict }: { lang: Locale; dict: Dictionary }) {
  const t = dict.landing;
  return (
    <>
      <section aria-labelledby="landing-morning" className="landing-day moment moment-morning">
        <div className={`${inner} landing-cover flex flex-col items-center gap-4 text-center`}>
          <p className="landing-brand">{dict.common.appName}</p>
          <MomentIcon moment="morning" size={40} />
          <TypedTitle level={1} id="landing-morning" className="landing-title max-w-4xl" text={t.morning.title} />
          <p className="max-w-xl text-lg text-balance">{t.morning.body}</p>
          <Actions lang={lang} dict={dict} centered />
        </div>
        <div className={`${inner} pb-16 sm:pb-24`}>
          <Screenshot image={landingImages.editor[lang]} alt={t.shots.editorAlt} sizes="(min-width: 72rem) 72rem, 100vw" eager />
        </div>
      </section>

      <section aria-labelledby="landing-afternoon" className="landing-day moment moment-afternoon">
        <Separator moment="afternoon" />
        <div className={`${inner} flex flex-col items-center gap-10 pt-10 pb-16 sm:pb-24`}>
          <TypedTitle level={2} id="landing-afternoon" className="landing-heading text-center" text={t.afternoon.title} />
          <div className="landing-features w-full max-w-3xl">
            <FeatureList lang={lang} dict={t.afternoon} demo={dict.demo} errors={dict.errors} />
          </div>
          <div className="w-full max-w-5xl">
            <Screenshot image={landingImages.cards[lang]} alt={t.shots.cardsAlt} sizes="(min-width: 64rem) 64rem, 100vw" className="moment-rise" />
          </div>
        </div>
      </section>

      <section aria-labelledby="landing-evening" className="landing-day moment moment-evening">
        <Separator moment="evening" />
        <div className={`${inner} flex flex-col items-center gap-10 pt-10 pb-16 sm:pb-24`}>
          <TypedTitle level={2} id="landing-evening" className="landing-heading max-w-3xl text-center" text={t.evening.title} />
          <ul className="w-full max-w-4xl">
            {(Object.keys(featureIcons) as (keyof typeof featureIcons)[]).map((id) => {
              const Icon = featureIcons[id];
              const { title, body } = t.evening.items[id];
              return (
                <li key={id} className="landing-index-row">
                  <h3 className="landing-index-name">
                    <span aria-hidden="true" className="w-11 shrink-0 text-accent">
                      <Icon size={32} />
                    </span>
                    {title}
                  </h3>
                  <p className="text-lg text-text-muted">{body}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section aria-labelledby="landing-night" className="landing-night moment moment-night">
        <Separator moment="night" />
        <div className={`${inner} flex flex-col items-center gap-8 pt-14 pb-24 text-center`}>
          <TypedTitle level={2} id="landing-night" className="landing-title" text={t.night.title} />
          <Actions lang={lang} dict={dict} centered />
          <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2">
            <NightLight>
              <Image src={landingImages.mark} alt="" sizes="8rem" className="relative h-auto w-32" />
            </NightLight>
            {/* Por encima de la luz, que llega hasta aquí ya muy tenue. */}
            <p className="landing-brand relative">{dict.common.appName}</p>
          </div>
        </div>
      </section>
    </>
  );
}
