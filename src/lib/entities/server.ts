// Comprobaciones de las páginas de fichas y plantillas (las llamadas del navegador van por la API).
import "server-only";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { getDictionary, getLocale } from "@/i18n/get-dictionary";
import { loginPath } from "@/lib/auth/next-path";
import { getCurrentSession } from "@/lib/auth/session";
import { manuscriptService } from "@/lib/manuscript/server";
import { getSql } from "@/server/db/client";
import { createEntityService, EntityError, type EntityService } from "@/server/entities/service";
import { ManuscriptError } from "@/server/manuscript/service";

let service: EntityService | undefined;

function entityService(): EntityService {
  service ??= createEntityService({ sql: getSql() });
  return service;
}

/** Sin sesión completa se va al ingreso. `path` es la página pedida, sin el idioma, para volver a ella. */
export async function requirePage(path: string) {
  const lang = await getLocale();
  const dict = await getDictionary();
  const session = await getCurrentSession();
  if (!session || session.stage !== "full") redirect(loginPath(lang, `/${lang}${path}`));
  return { lang, dict, userId: session.user.id };
}

/** El libro de la ruta. Lo ajeno, inexistente o mal escrito es «no encontrado», sin distinguirlos. */
export async function requireBook(projectId: string, path = `/projects/${projectId}/entities`) {
  const page = await requirePage(path);
  if (!z.uuid().safeParse(projectId).success) notFound();
  try {
    const { project } = await manuscriptService().getOutline(page.userId, projectId);
    return { ...page, project: { id: project.id, title: project.title, seriesId: project.series_id } };
  } catch (error) {
    if (error instanceof ManuscriptError && error.code === "not_found") notFound();
    throw error;
  }
}

/** Una ficha del libro o de su saga; cualquier otra es «no encontrado» en la ruta de este libro. */
export async function requireCard(projectId: string, entityId: string) {
  const book = await requireBook(projectId, `/projects/${projectId}/entities/${entityId}`);
  if (!z.uuid().safeParse(entityId).success) notFound();
  try {
    const entity = await entityService().getEntity(book.userId, entityId);
    const inBook = entity.project_id === book.project.id;
    const inSeries = entity.series_id !== null && entity.series_id === book.project.seriesId;
    if (!inBook && !inSeries) notFound();
    return { ...book, entityId: entity.id };
  } catch (error) {
    if (error instanceof EntityError && error.code === "not_found") notFound();
    throw error;
  }
}
