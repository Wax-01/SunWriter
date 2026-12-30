import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LogoutButton } from "@/components/auth/LogoutButton";
import { DemoNotice } from "@/components/demo/DemoNotice";
import { NewProjectForm } from "@/components/library/NewProjectForm";
import { ProjectList } from "@/components/library/ProjectList";
import { PaletteSync } from "@/components/PaletteSync";
import { Skeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { chapterWords } from "@/lib/editor/chapter-label";
import { loginPath } from "@/lib/auth/next-path";
import { getCurrentSession } from "@/lib/auth/session";
import { manuscriptService } from "@/lib/manuscript/server";
import { getCurrentPreferences } from "@/server/preferences/current";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).projects.title };
}

export default async function ProjectsPage() {
  const dict = await getDictionary();
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="mx-auto w-full max-w-4xl px-4 py-10">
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
  if (!session || session.stage !== "full") redirect(loginPath(lang, `/${lang}/projects`));
  const projects = await manuscriptService().listProjects(session.user.id);
  const { palette, projectsView } = await getCurrentPreferences();
  const t = dict.projects;
  const demoExpiresAt = session.user.demoExpiresAt;
  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-8 px-4 py-10">
      <PaletteSync palette={palette} />
      {demoExpiresAt && (
        <DemoNotice lang={lang} userId={session.user.id} expiresAt={demoExpiresAt.toISOString()} dict={dict.demo} />
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{t.title}</h1>
        <Link href={`/${lang}/account`} className="inline-flex min-h-10 items-center rounded-control text-accent underline underline-offset-4">
          {t.account}
        </Link>
      </div>
      {projects.length === 0 ? (
        <div className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">{t.emptyTitle}</h2>
          <p className="text-base text-text-muted">{t.emptyBody}</p>
        </div>
      ) : (
        <ProjectList
          lang={lang}
          initialView={projectsView}
          projects={projects.map((project) => ({ id: project.id, title: project.title, updatedAt: project.updated_at.toISOString() }))}
          dict={{
            listLabel: t.listLabel,
            viewLabel: t.viewLabel,
            viewRows: t.viewRows,
            viewCards: t.viewCards,
            row: {
              library: dict.library,
              withoutScenes: dict.withoutScenes.library,
              withoutScenesErrors: dict.withoutScenes.errors.manuscript,
              entities: dict.entities,
              updated: t.updated,
              words: chapterWords(dict.editor.structure),
              chapterDialogs: dict.chapterDialogs,
              errors: dict.errors,
            },
          }}
        />
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold">{t.newTitle}</h2>
        <NewProjectForm lang={lang} dict={t} errors={dict.errors} />
      </section>
      <div className="self-start">
        <LogoutButton lang={lang} userId={session.user.id} isDemo={demoExpiresAt !== null} dict={t} errors={dict.errors} />
      </div>
    </div>
  );
}
