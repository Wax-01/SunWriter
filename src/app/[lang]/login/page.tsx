import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/LoginForm";
import { FormSkeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).auth.login.title };
}

export default async function LoginPage() {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<FormSkeleton label={dict.common.loading} />}>
      <LoginGate />
    </Suspense>
  );
}

// Comprobación real de la sesión: con sesión completa no se muestra el ingreso.
async function LoginGate() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (session?.stage === "full") redirect(`/${lang}/projects`);
  return <LoginForm lang={lang} dict={dict.auth} errors={dict.errors} />;
}
