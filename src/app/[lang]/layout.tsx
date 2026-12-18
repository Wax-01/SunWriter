import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { AppBar } from "@/components/AppBar";
import { InlineScript } from "@/components/InlineScript";
import { hasLocale, locales } from "@/i18n/config";
import { getDictionary, getLocale, loadDictionary } from "@/i18n/get-dictionary";
import { themeInitScript } from "@/lib/theme";
import "../globals.css";

// Geist es un valor provisional de los tokens de letra (--font-ui y --font-mono, en globals.css).
const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

export async function generateMetadata({ params }: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const dict = await loadDictionary(lang);
  return {
    title: { default: dict.meta.title, template: `%s · ${dict.meta.title}` },
    description: dict.meta.description,
  };
}

export default async function RootLayout({ children }: LayoutProps<"/[lang]">) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    // suppressHydrationWarning: el script de <head> pone data-theme antes de que React hidrate.
    <html lang={lang} className={`${geistSans.variable} ${geistMono.variable} antialiased`} suppressHydrationWarning>
      <head>
        <InlineScript code={themeInitScript} />
      </head>
      <body className="flex min-h-dvh flex-col">
        <a
          href="#main"
          className="sr-only rounded-control bg-sheet px-4 py-2 text-text focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-10"
        >
          {dict.common.skipToContent}
        </a>
        <AppBar lang={lang} dict={dict} />
        <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
          {children}
        </main>
      </body>
    </html>
  );
}
