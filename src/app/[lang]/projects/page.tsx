import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { Skeleton } from "@/components/Skeleton";
import { fill } from "@/i18n/format";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).projects.title };
}

// Página provisional: un saludo y el cierre de sesión. La biblioteca de proyectos es otro ticket.
export default async function ProjectsPage() {
  const dict = await getDictionary();
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="mx-auto w-full max-w-md px-4 py-10">
          <span className="sr-only">{dict.common.loading}</span>
          <Skeleton className="mb-4 h-8 w-3/5" />
          <Skeleton className="mb-6 h-5 w-4/5" />
          <Skeleton className="h-11 w-40" />
        </div>
      }
    >
      <ProjectsGate />
    </Suspense>
  );
}

// Comprobación real de la sesión: sin sesión completa se va al ingreso.
async function ProjectsGate() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (!session || session.stage !== "full") redirect(`/${lang}/login`);
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-10">
      <h1 className="text-xl font-semibold">{fill(dict.projects.greeting, { name: session.user.name })}</h1>
      <p className="text-base text-text-muted">{dict.projects.body}</p>
      <LogoutButton lang={lang} dict={dict.projects} errors={dict.errors} />
    </div>
  );
}
