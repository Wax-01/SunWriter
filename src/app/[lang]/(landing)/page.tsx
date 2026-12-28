import { Suspense } from "react";
import type { Metadata, ResolvingMetadata } from "next";
import { redirect } from "next/navigation";
import { LandingContent } from "@/components/landing/LandingContent";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";

export async function generateMetadata(_props: PageProps<"/[lang]">, parent: ResolvingMetadata): Promise<Metadata> {
  const lang = await getLocale();
  const { landing, common } = await getDictionary();
  const title = landing.metaTitle;
  const description = landing.metaDescription;
  // La imagen la genera opengraph-image.tsx del segmento de arriba: definir `openGraph` aquí la perdería.
  const images = (await parent).openGraph?.images;
  return {
    title: { absolute: title },
    description,
    openGraph: { type: "website", siteName: common.appName, locale: lang, title, description, url: `/${lang}`, images },
    twitter: { card: "summary_large_image", title, description },
  };
}

// El contenido es estático. Solo la comprobación de sesión depende de la petición, aparte y sin ocupar sitio.
export default async function LandingPage() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <>
      <Suspense fallback={null}>
        <RedirectFullSession lang={lang} />
      </Suspense>
      <LandingContent lang={lang} dict={dict} />
    </>
  );
}

// Con sesión completa se va a los proyectos. Con `mfa_pending` o la demo vencida se ve la landing.
async function RedirectFullSession({ lang }: { lang: string }) {
  const session = await getCurrentSession();
  if (session?.stage === "full") redirect(`/${lang}/projects`);
  return null;
}
