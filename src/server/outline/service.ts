// Casos de uso de la escaleta. Todo corre dentro de withUser(): RLS aísla a cada escritor.
import { randomBytes } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type {
  BookOutline, ChapterPlan, OutlineColumn, OutlineColumns, SynopsisResult,
} from "../../lib/outline/types";
import { withUser } from "../db/with-user";
import { lockStructure } from "../entities/repository";
import { lockProject } from "../manuscript/repository";
import { OutlineError } from "./errors";
import * as repo from "./repository";
import type { ChapterPlanChange, ColumnsChange, SynopsisChange } from "./schemas";

export { OutlineError, type OutlineErrorCode } from "./errors";

const notFound = (message: string) => new OutlineError("not_found", message);
const conflict = (message: string, currentVersion: number) =>
  new OutlineError("version_conflict", message, { currentVersion });

const DEADLOCK = "40P01";

/**
 * Red de seguridad para las escrituras de la escaleta: vaciar la papelera bloquea capítulos en su propio orden, y
 * quitar una columna con valores puede cruzarse con crear o restaurar una escena. Si Postgres detecta un
 * interbloqueo, deshace una de las dos transacciones; si es la de la escaleta, se repite con datos frescos. Si es la
 * otra, no la cubre esto.
 */
export async function retryOnDeadlock<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts || (err as { code?: string }).code !== DEADLOCK) throw err;
    }
  }
}

const newColumnKey = () => `c_${randomBytes(5).toString("hex")}`;

const plan = (row: repo.ChapterRow, plannedEntityIds: string[]): ChapterPlan => ({
  id: row.id,
  description: row.description,
  storyDate: row.story_date,
  values: row.outline_values,
  plannedEntityIds,
  version: row.outline_version,
});

/** Los ids de ficha de cada capítulo, en el orden de la consulta. */
function byChapter(links: repo.Link[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const link of links) {
    const ids = map.get(link.chapter_id);
    if (ids) ids.push(link.entity_id);
    else map.set(link.chapter_id, [link.entity_id]);
  }
  return map;
}

export function createOutlineService({ sql }: { sql: Sql }) {
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(sql, userId, fn);

  async function bookOrThrow(tx: TransactionSql, projectId: string) {
    const book = await repo.getBook(tx, projectId);
    if (!book) throw notFound("Libro no encontrado.");
    return book;
  }

  return {
    /** La escaleta entera, vista en un mismo momento. */
    getOutline: (userId: string, projectId: string): Promise<BookOutline> =>
      withUser(sql, userId, async (tx) => {
        const book = await bookOrThrow(tx, projectId);
        const groups = await repo.listGroups(tx, book);
        const entities = await repo.listEntities(tx, book);
        const chapters = await repo.listChapters(tx, book.id);
        const planned = byChapter(await repo.listPlanned(tx, book.id));
        const mentioned = byChapter(await repo.listMentioned(tx, book.id));
        const scenes = await repo.listScenes(tx, book.id);
        return {
          project: {
            id: book.id,
            title: book.title,
            seriesId: book.series_id,
            chapterNumbering: book.chapter_numbering,
            withoutScenes: book.without_scenes,
          },
          columns: book.outline_columns,
          columnsVersion: book.outline_version,
          groups,
          entities,
          chapters: chapters.map((c) => ({
            ...plan(c, planned.get(c.id) ?? []),
            title: c.title,
            numbered: c.numbered,
            mentionedEntityIds: mentioned.get(c.id) ?? [],
            scenes: scenes
              .filter((s) => s.chapterId === c.id)
              .map(({ id, title, synopsis, synopsisVersion }) => ({ id, title, synopsis, synopsisVersion })),
          })),
        };
      }, { isolation: "repeatable read" }),

    /** Reemplaza la lista de columnas del libro. Quitar una borra sus valores. */
    updateColumns: (userId: string, projectId: string, input: ColumnsChange): Promise<OutlineColumns> =>
      retryOnDeadlock(() =>
        as(userId, async (tx) => {
          await repo.lockOutline(tx, projectId);
          if (!(await lockProject(tx, projectId))) throw notFound("Libro no encontrado.");
          const book = await bookOrThrow(tx, projectId);
          if (book.outline_version !== input.baseVersion) {
            throw conflict("Las columnas se guardaron desde otro lugar.", book.outline_version);
          }
          const known = new Set(book.outline_columns.map((c) => c.key));
          const columns: OutlineColumn[] = input.columns.map(({ key, label, type }) => {
            if (key !== undefined && !known.has(key)) {
              throw new OutlineError("unknown_column", "Una de las columnas ya no existe.");
            }
            return { key: key ?? newColumnKey(), label, type };
          });
          const kept = new Set(columns.map((c) => c.key));
          const removed = [...known].filter((k) => !kept.has(k));
          if (removed.length > 0) {
            const used = await repo.countColumnValues(tx, book.id, removed);
            if (used.columns.some((c) => !input.confirmRemoval.includes(c.key))) {
              throw new OutlineError("column_not_empty", "La columna tiene contenido: confirma que quieres borrarlo.", used);
            }
            await repo.removeColumnValues(tx, book.id, removed);
          }
          return { columns, columnsVersion: await repo.updateColumns(tx, book.id, columns) };
        }),
      ),

    /** Lo planeado de un capítulo. Si algo no vale, no se guarda nada. */
    updateChapter: (userId: string, chapterId: string, input: ChapterPlanChange): Promise<ChapterPlan> =>
      retryOnDeadlock(() =>
        as(userId, async (tx) => {
          // Salir de una saga quita lo planeado: no a la vez que se añade.
          await lockStructure(tx, "shared");
          const found = await repo.getChapter(tx, chapterId);
          if (!found) throw notFound("Capítulo no encontrado.");
          await repo.lockOutline(tx, found.project_id);
          // El capítulo antes que las fichas, como al borrar el libro: al revés se interbloquean.
          const chapter = await repo.lockChapter(tx, chapterId);
          if (!chapter) throw notFound("Capítulo no encontrado.");
          const usable = await repo.lockUsableEntities(tx, chapter.project_id, input.entityIds ?? []);
          if (chapter.outline_version !== input.baseVersion) {
            throw conflict("El capítulo se guardó desde otro lugar.", chapter.outline_version);
          }

          const values = new Map(Object.entries(chapter.outline_values));
          if (input.values) {
            const { outline_columns } = await bookOrThrow(tx, chapter.project_id);
            const known = new Set(outline_columns.map((c) => c.key));
            for (const [key, value] of Object.entries(input.values)) {
              if (!known.has(key)) throw new OutlineError("unknown_column", "Una de las columnas ya no existe.");
              if (value?.trim()) values.set(key, value);
              else values.delete(key);
            }
          }
          if (input.entityIds && usable.length !== input.entityIds.length) {
            throw new OutlineError("invalid_entity", "Una de las fichas ya no existe o no es de este libro.");
          }

          const saved = await repo.updateChapter(tx, chapter.id, {
            description: input.description ?? chapter.description,
            story_date: input.storyDate ?? chapter.story_date,
            outline_values: Object.fromEntries(values),
            // También sube si solo cambian las fichas, que están en otra tabla.
            outline_version: chapter.outline_version + 1,
          });
          if (input.entityIds) await repo.setPlanned(tx, chapter.id, input.entityIds);
          return plan(saved, await repo.plannedOf(tx, chapter.id));
        }),
      ),

    updateSynopsis: (userId: string, sceneId: string, input: SynopsisChange): Promise<SynopsisResult> =>
      as(userId, async (tx) => {
        const saved = await repo.updateSynopsis(tx, sceneId, input.baseVersion, input.synopsis);
        if (saved) return saved;
        const current = await repo.currentSynopsisVersion(tx, sceneId);
        if (current === null) throw notFound("Escena no encontrada.");
        throw conflict("La sinopsis se guardó desde otro lugar.", current);
      }),
  };
}

export type OutlineService = ReturnType<typeof createOutlineService>;
