import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { NewEntityForm } from "@/components/entities/NewEntityForm";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireBook } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).entities.newTitle };
}

export default async function NewEntityPage({ params }: PageProps<"/[lang]/projects/[projectId]/entities/new">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <NewEntity params={params} />
    </Suspense>
  );
}

async function NewEntity({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { lang, dict, project } = await requireBook(projectId, `/projects/${projectId}/entities/new`);
  const t = dict.entities;
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
      <Link href={`/${lang}/projects/${project.id}/entities`} className="self-start rounded-control text-accent underline underline-offset-4">
        {t.backToList}
      </Link>
      <h1 className="heading-display text-xl font-semibold">{t.newTitle}</h1>
      <NewEntityForm key={project.id} lang={lang} projectId={project.id} seriesId={project.seriesId} dict={t} errors={dict.errors} />
    </div>
  );
}
