import { Suspense } from "react";
import type { Metadata } from "next";
import { BackLink } from "@/components/BackLink";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { OutlineScreen } from "@/components/outline/OutlineScreen";
import { resolveView } from "@/components/outline/view-ids";
import { fill } from "@/i18n/format";
import { getDictionary } from "@/i18n/get-dictionary";
import { requireBook } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).outline.pageTitle };
}

type Props = PageProps<"/[lang]/projects/[projectId]/outline">;

export default async function OutlinePage({ params, searchParams }: Props) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.outline.loading} />}>
      <Outline params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Outline({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { projectId } = await params;
  const { view } = await searchParams;
  const requested = typeof view === "string" ? view : undefined;
  const path = `/projects/${projectId}/outline${requested ? `?view=${encodeURIComponent(requested)}` : ""}`;
  const { lang, dict, project } = await requireBook(projectId, path);
  const t = dict.outline;
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <BackLink href={`/${lang}/projects/${project.id}`} leave={dict.leave}>
        {t.openBook}
      </BackLink>
      <h1 className="text-xl font-semibold break-words">{fill(t.title, { title: project.title })}</h1>
      <OutlineScreen
        key={project.id}
        lang={lang}
        projectId={project.id}
        view={resolveView(requested)}
        dict={{ outline: t, entities: dict.entities, editor: dict.editor, errors: dict.errors, leave: dict.leave }}
      />
    </div>
  );
}
