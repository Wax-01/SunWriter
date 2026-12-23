import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RegisterForm } from "@/components/auth/RegisterForm";
import { FormSkeleton } from "@/components/Skeleton";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { getCurrentSession } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getDictionary()).auth.register.title };
}

export default async function RegisterPage() {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<FormSkeleton label={dict.common.loading} fields={3} />}>
      <RegisterGate />
    </Suspense>
  );
}

// Comprobación real de la sesión: con sesión completa no se muestra el registro.
async function RegisterGate() {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (session?.stage === "full") redirect(`/${lang}/projects`);
  return <RegisterForm lang={lang} dict={dict.auth} errors={dict.errors} />;
}
