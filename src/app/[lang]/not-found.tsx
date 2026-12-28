import { ButtonLink } from "@/components/Button";
import { SiteShell } from "@/components/SiteShell";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";

export default async function NotFound() {
  const lang = await getLocale();
  const dict = await getDictionary();
  return (
    <SiteShell>
      <div className="mx-auto flex w-full max-w-md flex-col items-start gap-4 px-4 py-10">
        <h1 className="heading-display text-xl font-semibold">{dict.common.notFoundTitle}</h1>
        <p className="text-base text-text-muted">{dict.common.notFoundBody}</p>
        <ButtonLink href={`/${lang}`}>{dict.common.notFoundAction}</ButtonLink>
      </div>
    </SiteShell>
  );
}
