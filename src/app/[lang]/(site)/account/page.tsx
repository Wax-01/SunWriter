import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { MfaSection } from "@/components/account/MfaSection";
import { PaletteSection } from "@/components/account/PaletteSection";
import { PageSkeleton } from "@/components/entities/PageSkeleton";
import { GuardedLink } from "@/components/leave-guard";
import { PaletteSync } from "@/components/PaletteSync";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { loginPath } from "@/lib/auth/next-path";
import { getCurrentSession } from "@/lib/auth/session";
import { authService } from "@/server/auth/routes";
import { getCurrentPreferences } from "@/server/preferences/current";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).account.title };
}

export default async function AccountPage() {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageSkeleton label={dict.common.loading} />}>
      <Account />
    </Suspense>
  );
}

// Comprobación real de la sesión: solo se muestran los datos de la propia cuenta.
async function Account() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (!session || session.stage !== "full") redirect(loginPath(lang, `/${lang}/account`));
  const { user } = session;
  const demo = user.demoExpiresAt !== null;
  const mfa = demo ? null : await authService().mfaStatus(user.id);
  const t = dict.account;
  const { palette } = await getCurrentPreferences();
  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-6 px-4 py-10">
      <GuardedLink href={`/${lang}/projects`} leave={dict.leave} className="self-start rounded-control text-accent underline underline-offset-4">
        {t.back}
      </GuardedLink>
      <PaletteSync palette={palette} />
      <h1 className="heading-display text-xl font-semibold">{t.title}</h1>
      <dl className="flex flex-col gap-3">
        <div>
          <dt className="text-sm text-text-muted">{t.nameLabel}</dt>
          <dd className="break-words">{user.name}</dd>
        </div>
        <div>
          <dt className="text-sm text-text-muted">{t.emailLabel}</dt>
          <dd className="break-all">{user.email}</dd>
        </div>
      </dl>
      <section className="flex flex-col gap-3">
        <h2 className="heading-title text-lg font-semibold">{t.paletteTitle}</h2>
        <p className="text-base text-text-muted">{t.paletteBody}</p>
        <PaletteSection nav={dict.nav} errors={dict.errors} />
      </section>
      <section className="flex flex-col gap-3">
        <h2 className="heading-title text-lg font-semibold">{t.mfaTitle}</h2>
        {mfa ? (
          <MfaSection key={user.id} lang={lang} email={user.email} initial={mfa} dict={t} errors={dict.errors} />
        ) : (
          <p>{t.demo}</p>
        )}
      </section>
    </div>
  );
}
