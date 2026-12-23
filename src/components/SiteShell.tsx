import { AppBar } from "@/components/AppBar";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";

// Barra general y contenido principal de las páginas que no son el editor (el editor tiene su propia barra).
export async function SiteShell({ children }: { children: React.ReactNode }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <>
      <AppBar lang={lang} dict={dict} />
      <main id="main" tabIndex={-1} className="flex flex-1 flex-col outline-none">
        {children}
      </main>
    </>
  );
}
