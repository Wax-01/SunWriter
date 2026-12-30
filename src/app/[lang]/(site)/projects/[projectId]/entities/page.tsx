import { Suspense } from "react";
import type { Metadata } from "next";
import { BackLink } from "@/components/BackLink";
import { EntityList } from "@/components/entities/EntityList";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { fill } from "@/i18n/format";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireBook } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).entities.listPageTitle };
}

export default async function EntitiesPage({ params }: PageProps<"/[lang]/projects/[projectId]/entities">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <Entities params={params} />
    </Suspense>
  );
}

async function Entities({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { lang, dict, project } = await requireBook(projectId);
  const t = dict.entities;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <BackLink href={`/${lang}/projects`} leave={dict.leave}>
        {t.backToProjects}
      </BackLink>
      <h1 className="text-xl font-semibold break-words">{fill(t.listTitle, { title: project.title })}</h1>
      <EntityList key={project.id} lang={lang} projectId={project.id} dict={t} errors={dict.errors} />
    </div>
  );
}
