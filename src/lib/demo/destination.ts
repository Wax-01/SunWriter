// Adónde se entra tras crear la demo: el libro editado más recientemente, o la biblioteca.
import type { Locale } from "@/i18n/config";

/** `projects` es null si la lista no se pudo leer. */
export function demoDestination(lang: Locale, projects: readonly { id: string; updated_at: string }[] | null): string {
  const latest = [...(projects ?? [])].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0];
  return latest ? `/${lang}/projects/${latest.id}` : `/${lang}/projects`;
}
