import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { GroupList } from "@/components/entities/GroupList";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { fill } from "@/i18n/format";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireBook } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).templates.pageTitle };
}

export default async function GroupsPage({ params }: PageProps<"/[lang]/projects/[projectId]/groups">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <Groups params={params} />
    </Suspense>
  );
}

async function Groups({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const { lang, dict, project } = await requireBook(projectId, `/projects/${projectId}/groups`);
  const t = dict.templates;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <Link href={`/${lang}/projects/${project.id}/entities`} className="self-start rounded-control text-accent underline underline-offset-4">
        {t.backToList}
      </Link>
      <h1 className="text-xl font-semibold break-words">{fill(t.title, { title: project.title })}</h1>
      <p className="rounded-control border border-border bg-surface p-3">{project.seriesId ? t.seriesNotice : t.notice}</p>
      <GroupList
        key={project.id}
        lang={lang}
        projectId={project.id}
        seriesId={project.seriesId}
        dict={{ templates: t, entities: dict.entities, errors: dict.errors, leave: dict.leave }}
      />
    </div>
  );
}
