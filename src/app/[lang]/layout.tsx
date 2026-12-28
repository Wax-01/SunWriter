import type { Metadata } from "next";
import { Geist, Geist_Mono, Literata, Sofia_Sans, Sofia_Sans_Extra_Condensed } from "next/font/google";
import { InlineScript } from "@/components/InlineScript";
import { hasLocale, locales } from "@/i18n/config";
import { getDictionary, getLocale, loadDictionary } from "@/i18n/get-dictionary";
import { paletteInitScript } from "@/lib/palette";
import { siteUrl } from "@/lib/site-url";
import { themeInitScript } from "@/lib/theme";
import "../globals.css";

// Letras de los estilos (los tokens están en globals.css). Solo se precargan las del estilo inicial que se ven al
// entrar; las demás se descargan cuando algo las usa: Literata en la hoja y Geist con Neutra.
const sofia = Sofia_Sans({ variable: "--font-sofia", subsets: ["latin"] });
const sofiaCondensed = Sofia_Sans_Extra_Condensed({ variable: "--font-sofia-condensed", subsets: ["latin"] });
const literata = Literata({ variable: "--font-literata", subsets: ["latin"], style: ["normal", "italic"], preload: false });
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"], preload: false });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], preload: false });
const fontVariables = [sofia, sofiaCondensed, literata, geistSans, geistMono].map((font) => font.variable).join(" ");

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const dict = await loadDictionary(lang);
  return {
    metadataBase: siteUrl(),
    title: { default: dict.meta.title, template: `%s · ${dict.meta.title}` },
    description: dict.meta.description,
  };
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    // suppressHydrationWarning: el script de <head> pone data-theme y data-palette antes de que React hidrate.
    <html lang={lang} className={`${fontVariables} antialiased`} suppressHydrationWarning>
      <head>
        <InlineScript code={themeInitScript + paletteInitScript} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only rounded-control bg-sheet px-4 py-2 text-text focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-10"
        >
          {dict.common.skipToContent}
        </a>
        {/* Cada grupo de rutas pone su barra y su <main id="main">. */}
        {children}
      </body>
    </html>
  );
}
