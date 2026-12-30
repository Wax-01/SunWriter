// Procesa la cola de exportación: toma un trabajo, lee el libro, lo convierte y guarda el archivo. Corre como
// sunwriter_app; cada trabajo, dentro de la identidad de su dueño.
// Sin "server-only": también lo usa scripts/process-exports.ts.
import type { Sql, TransactionSql } from "postgres";
import { findUserById } from "../auth/repository";
import { withUser, type WithUserOptions } from "../db/with-user";
import { extractMentionIds } from "../manuscript/content";
import { getProject, listChapters, listScenesWithContent } from "../manuscript/repository";
import { getStored as getStoredPreferences } from "../preferences/repository";
import { resolvePreferences } from "../preferences/schemas";
import { buildBook, countElements, longestParagraph, type Book } from "./document";
import { toDocx } from "./docx";
import type { ExportFormat } from "./format";
import { toPdf } from "./pdf";
import * as repo from "./repository";

export const EXPORT_QUEUE = {
  maxAttempts: 3,
  /** Una función de Vercel dura como mucho 5 minutos: pasado este tiempo, el proceso murió. */
  staleSeconds: 10 * 60,
  /** Vida del archivo, y también del registro de un trabajo fallido. */
  ttlSeconds: 24 * 60 * 60,
  /** Las respuestas de Vercel sin streaming admiten 4,5 MB. */
  maxBytes: 4 * 1024 * 1024,
  /** Solo PDF: maquetar un párrafo tarda el cuadrado de su largo, y uno gigante no acabaría a tiempo (ADR 0011). */
  maxPdfParagraphChars: 250_000,
  /** En los dos formatos: cada párrafo, tramo o salto ocupa memoria, y con cientos de miles se agotan 2 GB. */
  maxElements: 100_000,
  /** No se empieza otro trabajo pasado este tiempo; deja margen hasta los 300 s. */
  budgetMs: 200_000,
  batchSize: 50,
};

export type ProcessorDeps = Partial<typeof EXPORT_QUEUE> & {
  sql: Sql;
  convert?: (book: Book, format: ExportFormat) => Promise<Buffer>;
};

export type JobOutcome = "done" | "retry" | "failed" | "skipped";

const convertBook = (book: Book, format: ExportFormat) => (format === "docx" ? toDocx(book) : toPdf(book));

/** Para el registro: el tipo de error y dónde pasó, nunca el mensaje (podría llevar texto del manuscrito). */
function describe(err: unknown) {
  const e = err as { name?: string; code?: string; stack?: string };
  return { name: e?.name, code: e?.code, at: e?.stack?.split("\n").filter((l) => l.startsWith("    at ")).slice(0, 5) };
}

export function createExportProcessor({ sql, convert = convertBook, ...options }: ProcessorDeps) {
  const config = { ...EXPORT_QUEUE, ...options };
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>, o?: WithUserOptions) =>
    withUser(sql, userId, fn, o);

  /** El libro tal como está ahora, leído en un solo momento aunque se esté editando. null si ya no existe. */
  async function readBook(userId: string, job: repo.ExportJobRow): Promise<Book | null> {
    // users no es de app_user: se lee aparte, como sunwriter_app.
    const author = job.include_author ? ((await findUserById(sql, userId))?.name ?? null) : null;
    const data = await as(userId, async (tx) => {
      const project = await getProject(tx, job.project_id);
      if (!project) return null;
      const chapters = await listChapters(tx, job.project_id);
      const scenes = await listScenesWithContent(tx, job.project_id);
      const mentioned = [...new Set(scenes.flatMap((s) => extractMentionIds(s.content).ids))];
      const entities = mentioned.length === 0 ? [] : await tx<{ id: string; name: string }[]>`
        SELECT id, name FROM sunwriter.entities WHERE id = ANY(${mentioned}::uuid[])`;
      const { sceneSeparator, spaceBetweenScenes } = resolvePreferences(await getStoredPreferences(tx));
      return { project, chapters, scenes, entities, sceneSeparator, spaceBetweenScenes };
    }, { isolation: "repeatable read" });
    if (!data) return null;
    return buildBook({
      title: data.project.title,
      author,
      locale: job.locale,
      chapters: data.chapters.map((c) => ({
        title: c.title,
        numbered: c.numbered,
        scenes: data.scenes.filter((s) => s.chapter_id === c.id),
      })),
      // Sin elegir todavía son arábigos, como en pantalla.
      numbering: data.project.chapter_numbering,
      titleFormat: { font: data.project.title_font, size: data.project.title_size, align: data.project.title_align },
      names: new Map(data.entities.map((e) => [e.id, e.name])),
      separator: data.sceneSeparator,
      spaceBetweenScenes: data.spaceBetweenScenes,
    });
  }

  async function processJob(jobId: string, ownerId: string): Promise<JobOutcome> {
    const { job, exhausted } = await as(ownerId, async (tx) => {
      if (await repo.failExhaustedJob(tx, jobId, config)) return { job: null, exhausted: true };
      return { job: await repo.claimJob(tx, jobId, config), exhausted: false };
    });
    if (exhausted) return "failed";
    if (!job) return "skipped";

    const fail = async (code: string): Promise<JobOutcome> =>
      (await as(ownerId, (tx) => repo.failJob(tx, job.id, job.attempts, code, config.ttlSeconds))) ? "failed" : "skipped";
    try {
      const book = await readBook(ownerId, job);
      if (!book) return "skipped"; // borraron el libro: el trabajo cayó en cascada
      // Los dos topes se miran antes de convertir, que es lo que costaría. No se reintenta: daría lo mismo.
      if (countElements(book) > config.maxElements) return await fail("too_many_elements");
      if (job.format === "pdf" && longestParagraph(book) > config.maxPdfParagraphChars) {
        return await fail("paragraph_too_large");
      }
      const file = await convert(book, job.format);
      // El mismo archivo saldría igual de grande: no se reintenta.
      if (file.length > config.maxBytes) return await fail("file_too_large");
      const saved = await as(ownerId, (tx) => repo.completeJob(tx, job.id, job.attempts, file, config.ttlSeconds));
      return saved ? "done" : "skipped";
    } catch (err) {
      console.error(`[exports] falló el trabajo ${job.id} (intento ${job.attempts})`, describe(err));
      if (job.attempts >= config.maxAttempts) return fail("conversion_failed");
      return (await as(ownerId, (tx) => repo.retryJob(tx, job.id, job.attempts))) ? "retry" : "skipped";
    }
  }

  return {
    processJob,

    /** Lo pendiente y lo abandonado de todas las cuentas. Cada trabajo se intenta como mucho una vez por pasada. */
    async processQueue() {
      const started = Date.now();
      const summary = { done: 0, retry: 0, failed: 0, skipped: 0, errors: 0 };
      for (const { id, owner_id } of await repo.listQueue(sql, config.staleSeconds, config.batchSize)) {
        if (Date.now() - started >= config.budgetMs) break;
        try {
          summary[await processJob(id, owner_id)]++;
        } catch (err) {
          summary.errors++; // que falle un trabajo no detiene a los demás
          console.error(`[exports] no se pudo procesar el trabajo ${id}`, describe(err));
        }
      }
      return summary;
    },
  };
}

export type ExportProcessor = ReturnType<typeof createExportProcessor>;
