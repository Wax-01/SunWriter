import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { LocalDate } from "@/components/library/LocalDate";
import { NewProjectForm } from "@/components/library/NewProjectForm";
import { Skeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";
import { manuscriptService } from "@/lib/manuscript/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).projects.title };
}

export default async function ProjectsPage() {
  const dict = await getDictionary();
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="mx-auto w-full max-w-2xl px-4 py-10">
          <span className="sr-only">{dict.common.loading}</span>
          <Skeleton className="mb-6 h-8 w-2/5" />
          <Skeleton className="mb-3 h-14 w-full" />
          <Skeleton className="mb-8 h-14 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      }
    >
      <Library />
    </Suspense>
  );
}

// Comprobación real de la sesión: sin sesión completa se va al ingreso.
async function Library() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (!session || session.stage !== "full") redirect(`/${lang}/login`);
  const projects = await manuscriptService().listProjects(session.user.id);
  const t = dict.projects;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-8 px-4 py-10">
      <h1 className="text-xl font-semibold">{t.title}</h1>
      {projects.length === 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t.emptyTitle}</h2>
          <p className="text-base text-text-muted">{t.emptyBody}</p>
        </div>
      ) : (
        <ul aria-label={t.listLabel} className="divide-y divide-divider rounded-sheet border border-divider bg-sheet">
          {projects.map((project) => (
            <li key={project.id}>
              <Link
                href={`/${lang}/projects/${project.id}`}
                className="flex min-h-14 flex-col justify-center gap-0.5 px-4 py-2 hover:bg-surface active:bg-divider"
              >
                <span className="text-base font-medium break-words">{project.title}</span>
                <span className="text-sm text-text-muted">
                  <LocalDate date={project.updated_at.toISOString()} lang={lang} template={t.updated} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t.newTitle}</h2>
        <NewProjectForm lang={lang} dict={t} errors={dict.errors} />
      </section>
      <div className="self-start">
        <LogoutButton lang={lang} userId={session.user.id} dict={t} errors={dict.errors} />
      </div>
    </div>
  );
}
