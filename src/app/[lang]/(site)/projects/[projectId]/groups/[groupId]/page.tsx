import { Suspense } from "react";
import type { Metadata } from "next";
import { GroupEditor } from "@/components/entities/GroupEditor";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireBook } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).templates.pageTitle };
}

export default async function GroupPage({ params }: PageProps<"/[lang]/projects/[projectId]/groups/[groupId]">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <Gate params={params} />
    </Suspense>
  );
}

async function Gate({ params }: { params: Promise<{ projectId: string; groupId: string }> }) {
  const { projectId, groupId } = await params;
  const { lang, dict, project } = await requireBook(projectId, `/projects/${projectId}/groups/${groupId}`);
  // Un grupo de otro libro o que ya no existe lo dice la propia pantalla, con la lista de este libro.
  return (
    <GroupEditor
      key={`${project.id}:${groupId}`}
      lang={lang}
      projectId={project.id}
      groupId={groupId.toLowerCase()}
      seriesId={project.seriesId}
      dict={{ templates: dict.templates, entities: dict.entities, errors: dict.errors, leave: dict.leave }}
    />
  );
}
