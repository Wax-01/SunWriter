import { Suspense } from "react";
import type { Metadata } from "next";
import { EntityForm } from "@/components/entities/EntityForm";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { GuardedLink } from "@/components/leave-guard";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireCard } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).entities.listPageTitle };
}

export default async function EntityPage({ params }: PageProps<"/[lang]/projects/[projectId]/entities/[entityId]">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <Card params={params} />
    </Suspense>
  );
}

async function Card({ params }: { params: Promise<{ projectId: string; entityId: string }> }) {
  const { projectId, entityId } = await params;
  const card = await requireCard(projectId, entityId);
  const { lang, dict, project } = card;
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <GuardedLink
        href={`/${lang}/projects/${project.id}/entities`}
        leave={dict.leave}
        className="self-start rounded-control text-accent underline underline-offset-4"
      >
        {dict.entities.backToList}
      </GuardedLink>
      <EntityForm
        key={card.entityId}
        lang={lang}
        projectId={project.id}
        entityId={card.entityId}
        dict={{ entities: dict.entities, leave: dict.leave, errors: dict.errors, structure: dict.editor.structure }}
      />
    </div>
  );
}
