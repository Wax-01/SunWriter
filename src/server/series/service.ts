// Casos de uso de las sagas: crearlas, meter y sacar libros y ordenarlos.
// Todo corre dentro de withUser(): RLS aísla a cada escritor.
import { generateKeyBetween } from "fractional-indexing";
import type { Sql, TransactionSql } from "postgres";
import { withUser } from "../db/with-user";
import { isNameClash } from "../entities/errors";
import { lockProjectEntities, lockStructure, seriesHasEntities } from "../entities/repository";
import {
  copyGroups, createDefaultGroup, mergeBookIntoSeries, projectScope, seriesScope,
} from "../entities/structure";
import type { MoveTarget } from "../manuscript/service";
import { lockScenesForJoin, resyncAfterJoin, resyncProjectMentions } from "../mentions/repository";
import { removeForeignPlans } from "../outline/repository";
import * as repo from "./repository";

export type SeriesErrorCode =
  | "not_found" | "invalid_move" | "stale_move" | "already_in_series" | "series_not_empty" | "duplicate_name";

export class SeriesError extends Error {
  constructor(readonly code: SeriesErrorCode, message: string) {
    super(message);
  }
}

const seriesNotFound = () => new SeriesError("not_found", "Saga no encontrada.");
const bookNotFound = () => new SeriesError("not_found", "Libro no encontrado.");

const UNIQUE_VIOLATION = "23505";
const POSITION_CONSTRAINT = "projects_series_id_position_key";

// retryOnPositionClash es una copia de la del manuscrito (allí no se exporta).

/** Red de seguridad: si dos posiciones chocan pese al bloqueo de la saga, se reintenta con datos frescos. */
async function retryOnPositionClash<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (i >= attempts || e.code !== UNIQUE_VIOLATION || e.constraint_name !== POSITION_CONSTRAINT) throw err;
    }
  }
}

export function createSeriesService({ sql }: { sql: Sql }) {
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(sql, userId, fn);

  async function seriesOrThrow(tx: TransactionSql, id: string) {
    const series = await repo.getSeries(tx, id);
    if (!series) throw seriesNotFound();
    return series;
  }

  async function lockOrThrow(tx: TransactionSql, id: string): Promise<string> {
    const locked = await repo.lockSeries(tx, id);
    if (!locked) throw seriesNotFound();
    return locked;
  }

  /** Cambiar de saga cambia de dónde salen grupos y fichas: nada de ellos se escribe entretanto. */
  const restructure = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) =>
    as(userId, async (tx) => {
      await lockStructure(tx, "exclusive");
      return fn(tx);
    }).catch((err: unknown) => {
      // Al unir o copiar grupos y tipos puede chocar un nombre que solo la BD considera repetido.
      if (!isNameClash(err)) throw err;
      throw new SeriesError("duplicate_name",
        "Dos grupos o tipos tienen nombres que la base de datos considera iguales: renombra uno y vuelve a intentarlo.");
    });

  return {
    listSeries: (userId: string) => as(userId, (tx) => repo.listSeries(tx)),

    createSeries: (userId: string, name: string) =>
      as(userId, async (tx) => {
        const series = await repo.insertSeries(tx, name);
        await createDefaultGroup(tx, seriesScope(series.id));
        return series;
      }),

    /** La saga con sus libros en orden. */
    getSeries: (userId: string, seriesId: string) =>
      as(userId, async (tx) => {
        const series = await seriesOrThrow(tx, seriesId);
        return { series, projects: await repo.listSeriesBooks(tx, seriesId) };
      }),

    renameSeries: (userId: string, seriesId: string, name: string) =>
      as(userId, async (tx) => {
        if (!(await repo.renameSeries(tx, seriesId, name))) throw seriesNotFound();
        return seriesOrThrow(tx, seriesId);
      }),

    /**
     * Solo una saga sin fichas. Los libros no se borran: se llevan una copia de los grupos, la FK les quita la
     * saga y el trigger de la 0004, la posición.
     */
    deleteSeries: (userId: string, seriesId: string) =>
      restructure(userId, async (tx) => {
        const id = await lockOrThrow(tx, seriesId);
        if (await seriesHasEntities(tx, id)) {
          throw new SeriesError("series_not_empty", "La saga tiene fichas: bórralas antes de borrar la saga.");
        }
        for (const book of await repo.listSeriesBooks(tx, id)) {
          await copyGroups(tx, seriesScope(id), projectScope(book.id), { enforceLimits: false });
        }
        await repo.deleteSeries(tx, id);
      }),

    /** Agrega al final. Idempotente si ya está en esta saga (created: false). */
    addProject: (userId: string, seriesId: string, projectId: string) =>
      retryOnPositionClash(() =>
        restructure(userId, async (tx) => {
          const id = await lockOrThrow(tx, seriesId);
          const position = generateKeyBetween(await repo.lastSeriesPosition(tx, id), null);
          // Orden de bloqueo del autoguardado: fichas, escenas y libro (este, en addToSeries).
          const entityIds = await lockProjectEntities(tx, projectId);
          const sceneIds = await lockScenesForJoin(tx, projectId, id, entityIds);
          const added = await repo.addToSeries(tx, projectId, id, position);
          if (added) {
            await repo.touchSeries(tx, id);
            await mergeBookIntoSeries(tx, added.id, id);
            await resyncAfterJoin(tx, added.id, sceneIds); // apariciones y texto, también en otros libros
            return { created: true, project: added };
          }
          const current = await repo.getMembership(tx, projectId);
          if (!current) throw bookNotFound();
          if (current.series_id === id) return { created: false, project: current };
          throw new SeriesError("already_in_series", "El libro ya está en otra saga. Sácalo de ella primero.");
        }),
      ),

    /** El libro se lleva una copia de los grupos; las fichas se quedan en la saga y salen de su escaleta. */
    removeProject: (userId: string, seriesId: string, projectId: string) =>
      restructure(userId, async (tx) => {
        const id = await lockOrThrow(tx, seriesId);
        if (!(await repo.removeFromSeries(tx, projectId, id))) throw bookNotFound();
        await copyGroups(tx, seriesScope(id), projectScope(projectId.toLowerCase()), { enforceLimits: false });
        await repo.touchSeries(tx, id);
        await resyncProjectMentions(tx, projectId); // quita las filas hacia fichas de la saga; el texto no se toca
        await removeForeignPlans(tx, projectId);
      }),

    moveProject: (userId: string, seriesId: string, projectId: string, target: MoveTarget) =>
      retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const id = await lockOrThrow(tx, seriesId);
          const project = await repo.getMembership(tx, projectId);
          if (!project || project.series_id !== id) throw bookNotFound();
          const neighbor = async (neighborId: string | null) => {
            if (!neighborId) return null;
            const n = await repo.getMembership(tx, neighborId);
            if (!n || n.series_id !== id || n.id === project.id) {
              throw new SeriesError("invalid_move", "Los libros vecinos deben ser otros libros de la misma saga.");
            }
            return n;
          };
          if (!target.afterId && !target.beforeId) throw new SeriesError("invalid_move", "Indica afterId o beforeId.");
          const after = await neighbor(target.afterId);
          const before = await neighbor(target.beforeId);
          // Los vecinos deben seguir siendo contiguos (o extremos reales), sin contar el libro que
          // se mueve. Si no, el cliente tiene una vista desactualizada y la clave calculada podría
          // ser la de otro libro.
          const next = await repo.nextSeriesBookId(tx, id, project.id, after?.series_position ?? null);
          if (next !== (before?.id ?? null)) {
            throw new SeriesError("stale_move", "El orden cambió mientras movías. Recarga y vuelve a intentarlo.");
          }
          const position = generateKeyBetween(after?.series_position ?? null, before?.series_position ?? null);
          await repo.setSeriesPosition(tx, project.id, position);
          await repo.touchSeries(tx, id);
          return { id: project.id, seriesId: id, position };
        }),
      ),
  };
}

export type SeriesService = ReturnType<typeof createSeriesService>;
