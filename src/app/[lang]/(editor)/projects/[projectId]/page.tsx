import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { EditorApp } from "@/components/editor/EditorApp";
import { Skeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { loginPath } from "@/lib/auth/next-path";
import { getCurrentSession } from "@/lib/auth/session";
import type { Outline } from "@/lib/manuscript/client";
import { manuscriptService } from "@/lib/manuscript/server";
import { ManuscriptError } from "@/server/manuscript/service";
import { getCurrentPreferences } from "@/server/preferences/current";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).editor.pageTitle };
}

export default async function EditorPage({ params, searchParams }: PageProps<"/[lang]/projects/[projectId]">) {
  const dict = await getDictionary();
  return (
    <Suspense
      fallback={
        <div role="status" aria-busy="true" className="flex h-dvh flex-col">
          <span className="sr-only">{dict.common.loading}</span>
          <div className="border-b border-divider px-3 py-2">
            <Skeleton className="h-9 w-full" />
          </div>
          {/* Sin columna de panel: aquí aún no se sabe si la cuenta lo tiene plegado. */}
          <div className="flex min-h-0 flex-1 bg-desk px-2 py-3 sm:px-4 sm:py-6">
            <div className="mx-auto flex w-full max-w-[calc(var(--sheet-measure)*1.25)] flex-col gap-3 rounded-sheet border border-divider bg-sheet px-5 py-6 sm:px-12 sm:py-10">
              <Skeleton className="h-5 w-full" />
              <Skeleton className="h-5 w-11/12" />
              <Skeleton className="h-5 w-4/5" />
            </div>
          </div>
        </div>
      }
    >
      <EditorGate params={params} searchParams={searchParams} />
    </Suspense>
  );
}

// Comprobación real de la sesión y de que el libro es de quien lo pide: lo ajeno, inexistente o mal escrito es
// «no encontrado», sin distinguirlos.
async function EditorGate({ params, searchParams }: PageProps<"/[lang]/projects/[projectId]">) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (!session || session.stage !== "full") {
    const { projectId } = await params;
    const { scene } = await searchParams;
    const query = typeof scene === "string" ? `?scene=${scene}` : "";
    redirect(loginPath(lang, `/${lang}/projects/${projectId}${query}`));
  }
  const { projectId } = await params;
  if (!z.uuid().safeParse(projectId).success) notFound();

  let outline: Outline;
  try {
    // La misma forma que entrega la API (las fechas como texto).
    outline = JSON.parse(JSON.stringify(await manuscriptService().getOutline(session.user.id, projectId))) as Outline;
  } catch (error) {
    if (error instanceof ManuscriptError && error.code === "not_found") notFound();
    throw error;
  }
  const preferences = await getCurrentPreferences();

  return (
    <EditorApp
      key={projectId}
      lang={lang}
      userId={session.user.id}
      userName={session.user.name}
      demoExpiresAt={session.user.demoExpiresAt?.toISOString() ?? null}
      dict={{ editor: dict.editor, entities: dict.entities, errors: dict.errors, leave: dict.leave, nav: dict.nav, projects: dict.projects, demo: dict.demo, newTab: dict.library.newTab, chapterDialogs: dict.chapterDialogs, withoutScenes: dict.withoutScenes }}
      initialOutline={outline}
      initialPreferences={preferences}
    />
  );
}
