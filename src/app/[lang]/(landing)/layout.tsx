import { LandingBar } from "@/components/landing/LandingBar";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";

// La landing tiene su propia barra y su pie.
export default async function LandingLayout({ children }: LayoutProps<"/[lang]">) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <>
      <LandingBar lang={lang} dict={dict} />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <LandingFooter lang={lang} dict={dict} />
    </>
  );
}
