import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { TemplateEditor } from "@/components/entities/TemplateEditor";
import { GuardedLink } from "@/components/leave-guard";
import { getDictionary } from "@/i18n/get-dictionary";
import { BASIC_FIELDS } from "@/lib/editor/entity-fields";
import { requirePage } from "@/lib/entities/server";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).templates.pageTitle };
}

export default async function TemplatePage({ params }: PageProps<"/[lang]/templates/[kind]">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <TemplateGate params={params} />
    </Suspense>
  );
}

async function TemplateGate({ params }: { params: Promise<{ kind: string }> }) {
  const { kind } = await params;
  const { lang, dict } = await requirePage(`/templates/${kind}`);
  if (kind !== "character" && kind !== "place") notFound();
  const t = dict.templates;
  // Los nombres que la ficha ya trae, para avisar si se pegan como campo extra.
  const basicNames = [dict.entities.nameLabel, ...BASIC_FIELDS[kind].map((id) => dict.entities.fields[id])];
  const link = "inline-flex min-h-10 items-center rounded-control px-3 hover:bg-sheet active:bg-divider aria-[current=page]:bg-divider aria-[current=page]:font-semibold aria-[current=page]:underline aria-[current=page]:underline-offset-4";
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-10">
      <GuardedLink href={`/${lang}/projects`} leave={dict.leave} className="self-start rounded-control text-accent underline underline-offset-4">
        {t.backToProjects}
      </GuardedLink>
      <h1 className="heading-display text-xl font-semibold">{kind === "character" ? t.titleCharacter : t.titlePlace}</h1>
      <nav aria-label={t.navLabel} className="flex gap-1">
        {(["character", "place"] as const).map((value) => (
          <GuardedLink
            key={value}
            href={`/${lang}/templates/${value}`}
            leave={dict.leave}
            aria-current={value === kind ? "page" : undefined}
            className={link}
          >
            {value === "character" ? t.characters : t.places}
          </GuardedLink>
        ))}
      </nav>
      <p className="rounded-control border border-border bg-surface p-3">{t.notice}</p>
      <TemplateEditor key={kind} kind={kind} dict={t} errors={dict.errors} basicNames={basicNames} />
    </div>
  );
}
