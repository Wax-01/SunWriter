import { Suspense } from "react";
import { redirect } from "next/navigation";
import { ButtonLink } from "@/components/Button";
import { DemoButton } from "@/components/demo/DemoButton";
import { Skeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";

// Landing mínima: el nombre, los enlaces a ingresar y crear cuenta y la entrada a la demo. Con sesión completa lleva a los proyectos.
export default async function HomePage() {
  const dict = await getDictionary();
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="mx-auto w-full max-w-md px-4 py-16">
          <span className="sr-only">{dict.common.loading}</span>
          <Skeleton className="mb-6 h-10 w-2/3" />
          <Skeleton className="h-11 w-full" />
        </div>
      }
    >
      <Landing />
    </Suspense>
  );
}

async function Landing() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (session?.stage === "full") redirect(`/${lang}/projects`);
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-16">
      <h1 className="text-2xl font-semibold">{dict.common.appName}</h1>
      <div className="flex flex-wrap gap-3">
        <ButtonLink href={`/${lang}/login`}>{dict.landing.login}</ButtonLink>
        <ButtonLink href={`/${lang}/register`} variant="secondary">
          {dict.landing.register}
        </ButtonLink>
      </div>
      <DemoButton lang={lang} dict={dict.demo} errors={dict.errors} label={dict.demo.start} />
    </div>
  );
}
