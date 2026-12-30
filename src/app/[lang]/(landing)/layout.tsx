import { Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";
import { LandingBar } from "@/components/landing/LandingBar";
import { LandingFooter } from "@/components/landing/LandingFooter";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";

// Las letras de la landing (landing.css): solo se cargan aquí.
const sofia = Sofia_Sans({ variable: "--font-sofia", subsets: ["latin"] });
const sofiaCondensed = Sofia_Sans_Extra_Condensed({ variable: "--font-sofia-condensed", subsets: ["latin"] });

// La landing tiene su propia barra y su pie.
export default async function LandingLayout({ children }: LayoutProps<"/[lang]">) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    // `contents`: pone las variables de las letras sin cambiar la disposición del <body>.
    <div className={`${sofia.variable} ${sofiaCondensed.variable} contents`}>
      <LandingBar lang={lang} dict={dict} />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
      <LandingFooter lang={lang} dict={dict} />
    </div>
  );
}
