import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { DemoExpiredPanel } from "@/components/demo/DemoExpiredPanel";
import { FormSkeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { afterLoginPath } from "@/lib/auth/next-path";
import { getSessionState } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).auth.login.title };
}

export default async function LoginPage({ searchParams }: PageProps<"/[lang]/login">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<FormSkeleton label={dict.common.loading} />}>
      <LoginGate searchParams={searchParams} />
    </Suspense>
  );
}

// Comprobación real de la sesión: con sesión completa no se muestra el ingreso, salvo que sea de demo. Con la demo
// vencida tampoco redirige (si no, habría un bucle): la explica.
async function LoginGate({ searchParams }: { searchParams: PageProps<"/[lang]/login">["searchParams"] }) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const { session, demoExpired } = await getSessionState();
  const demoUserId = session?.stage === "full" && session.user.demoExpiresAt ? session.user.id : null;
  const destination = afterLoginPath(lang, (await searchParams).next, demoExpired || demoUserId !== null);
  if (session?.stage === "full" && !demoUserId) redirect(destination);
  return (
    <LoginForm
      lang={lang}
      dict={dict.auth}
      errors={dict.errors}
      destination={destination}
      demoUserId={demoUserId}
      mfaPending={session?.stage === "mfa_pending"}
      notice={demoExpired && <DemoExpiredPanel lang={lang} dict={dict.demo} errors={dict.errors} />}
    />
  );
}
