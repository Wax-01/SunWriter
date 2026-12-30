// Casos de uso del manuscrito: libros, capítulos, escenas, autoguardado e historial.
// Todo corre dentro de withUser(): RLS aísla a cada escritor.
import { generateKeyBetween } from "fractional-indexing";
import type { Sql, TransactionSql } from "postgres";
import { withUser } from "../db/with-user";
import { lockStructure } from "../entities/repository";
import { createDefaultGroup, projectScope } from "../entities/structure";
import {
  countWords, docToText, extractMentionIds, InvalidDocumentError, mentionNames, validateDoc, type DocNode,
} from "./content";
import { lockEntityNames, syncSceneFromDoc } from "../mentions/repository";
import * as repo from "./repository";

export type ManuscriptErrorCode =
  | "not_found" | "version_conflict" | "invalid_move" | "stale_move" | "invalid_document" | "chapter_deleted";

/** Días que lo borrado sigue en la papelera antes de eliminarse de verdad (ADR 0008). */
export const TRASH_RETENTION_DAYS = 7;
const TRASH_RETENTION_SECONDS = TRASH_RETENTION_DAYS * 24 * 60 * 60;

/** Hasta cuándo se puede restaurar lo que se borró en deletedAt. */
const restorableUntil = (deletedAt: Date) => new Date(deletedAt.getTime() + TRASH_RETENTION_SECONDS * 1000);

export class ManuscriptError extends Error {
  constructor(readonly code: ManuscriptErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export type ManuscriptDeps = {
  sql: Sql;
  /** Como máximo una copia automática por escena en este intervalo (por defecto, 10 minutos). */
  autoVersionIntervalSeconds?: number;
};

/** Dónde dejar un elemento: entre afterId y beforeId (uno de los dos puede ser null = extremo). */
export type MoveTarget = { afterId: string | null; beforeId: string | null };

const notFound = (what: string) => new ManuscriptError("not_found", `${what} no encontrado.`);

const UNIQUE_VIOLATION = "23505";
// Índices únicos parciales (solo lo vivo cuenta): su nombre es el constraint_name del error 23505.
const POSITION_CONSTRAINTS = new Set(["chapters_project_position_live_key", "scenes_chapter_position_live_key"]);

/**
 * Red de seguridad: las altas y movimientos bloquean la fila del padre (ver repo.lockChapter), así que
 * dos peticiones no deberían calcular la misma clave. Si aun así chocan, la restricción UNIQUE lo
 * detecta y se reintenta con datos frescos, en vez de desordenar el manuscrito.
 */
async function retryOnPositionClash<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (i >= attempts || e.code !== UNIQUE_VIOLATION || !POSITION_CONSTRAINTS.has(e.constraint_name ?? "")) throw err;
    }
  }
}

// El cliente tiene una vista desactualizada del orden.
const staleMove = () => new ManuscriptError("stale_move", "El orden cambió mientras movías. Recarga y vuelve a intentarlo.");

/**
 * Los vecinos deben seguir siendo contiguos (o extremos reales), sin contar el elemento que se mueve.
 * nextId es el que de verdad sigue a afterId (o el primero, si no hay afterId): tiene que ser beforeId.
 * Si no, la clave calculada podría ser la de otro elemento o dejarlo donde el usuario no eligió.
 */
function assertContiguous(nextId: string | null, before: { id: string } | null): void {
  if (nextId !== (before?.id ?? null)) throw staleMove();
}

/**
 * Posición con la que vuelve un elemento restaurado: la suya si nadie la ocupa; si la ocupa un elemento vivo,
 * justo después del vivo que ahora está antes de ella (y antes del que ocupó el sitio).
 */
function restoredPosition(original: string, slot: repo.Slot): string {
  return slot.occupied ? generateKeyBetween(slot.prev, slot.next) : original;
}

export function createManuscriptService(deps: ManuscriptDeps) {
  const { sql } = deps;
  const intervalSeconds = deps.autoVersionIntervalSeconds ?? 10 * 60;
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(sql, userId, fn);

  function parseDoc(input: unknown): DocNode {
    try {
      return validateDoc(input);
    } catch (err) {
      if (err instanceof InvalidDocumentError) throw new ManuscriptError("invalid_document", err.message);
      throw err;
    }
  }

  /**
   * Limpieza perezosa: elimina de verdad lo vencido del usuario de la petición. Va en su propia transacción
   * para que un error o un 404 de la operación principal no la deshaga, y es de mejor esfuerzo: si falla, la
   * operación sigue (lo vencido nunca se ve ni se restaura, solo ocupa espacio hasta la próxima vez).
   */
  async function purgeExpired(userId: string): Promise<void> {
    try {
      await as(userId, (tx) => repo.purgeExpiredTrash(tx, TRASH_RETENTION_SECONDS));
    } catch (err) {
      console.error("[manuscript] no se pudo limpiar la papelera", err);
    }
  }

  /**
   * Texto plano con el nombre actual de cada ficha mencionada, aunque el documento traiga uno viejo. Bloquea
   * las fichas: llamar antes de actualizar la escena.
   */
  async function currentText(tx: TransactionSql, content: DocNode): Promise<string> {
    return docToText(content, mentionNames(await lockEntityNames(tx, extractMentionIds(content).ids)));
  }

  async function sceneOrThrow(tx: TransactionSql, id: string) {
    const scene = await repo.getScene(tx, id);
    if (!scene) throw notFound("Escena");
    return scene;
  }

  const updateProject = (userId: string, projectId: string, patch: repo.ProjectPatch) =>
    as(userId, async (tx) => {
      const showScenes = patch.without_scenes === false;
      if (showScenes) await repo.lockUntitledScenes(tx, projectId);
      if (!(await repo.lockProject(tx, projectId))) throw notFound("Libro");
      // Solo al pasar de sin escenas a con escenas, y en la misma transacción que el cambio: o todo o nada.
      if (showScenes && (await repo.getProject(tx, projectId))?.without_scenes) await repo.titleLoneScenes(tx, projectId);
      return (await repo.updateProject(tx, projectId, patch)) ?? Promise.reject(notFound("Libro"));
    });
  const updateChapter = (userId: string, chapterId: string, patch: repo.ChapterPatch) =>
    as(userId, async (tx) => (await repo.updateChapter(tx, chapterId, patch)) ?? Promise.reject(notFound("Capítulo")));

  return {
    // --- Libros --------------------------------------------------------------------------
    listProjects: (userId: string) => as(userId, (tx) => repo.listProjects(tx)),

    createProject: (userId: string, title: string) =>
      as(userId, async (tx) => {
        const project = await repo.insertProject(tx, title);
        await createDefaultGroup(tx, projectScope(project.id));
        return project;
      }),

    /** Estructura del libro: capítulos en orden, cada uno con sus escenas (sin el texto). */
    getOutline: (userId: string, projectId: string) =>
      as(userId, async (tx) => {
        const project = await repo.getProject(tx, projectId);
        if (!project) throw notFound("Libro");
        const [chapters, scenes] = await Promise.all([repo.listChapters(tx, projectId), repo.listSceneMeta(tx, projectId)]);
        return {
          project,
          chapters: chapters.map((c) => ({ ...c, scenes: scenes.filter((s) => s.chapter_id === c.id) })),
        };
      }),

    /** Manuscrito completo en orden de lectura (lectura continua y, más adelante, exportación). */
    getManuscript: (userId: string, projectId: string) =>
      as(userId, async (tx) => {
        const project = await repo.getProject(tx, projectId);
        if (!project) throw notFound("Libro");
        const [chapters, scenes] = await Promise.all([
          repo.listChapters(tx, projectId), repo.listScenesWithContent(tx, projectId),
        ]);
        return {
          project,
          chapters: chapters.map((c) => ({ ...c, scenes: scenes.filter((s) => s.chapter_id === c.id) })),
        };
      }),

    /** Título, numeración, formato de los títulos de capítulo y modo sin escenas: solo cambia lo que viene. */
    updateProject,

    renameProject: (userId: string, projectId: string, title: string) => updateProject(userId, projectId, { title }),

    deleteProject: (userId: string, projectId: string) =>
      as(userId, async (tx) => {
        // No a la vez que el libro entra en una saga: bloquean fichas y libro en orden contrario.
        await lockStructure(tx, "shared");
        if (!(await repo.deleteProject(tx, projectId))) throw notFound("Libro");
      }),

    // --- Capítulos -----------------------------------------------------------------------
    createChapter: (userId: string, projectId: string, title: string, description = "") =>
      retryOnPositionClash(() =>
        as(userId, async (tx) => {
          if (!(await repo.lockProject(tx, projectId))) throw notFound("Libro");
          const position = generateKeyBetween(await repo.lastChapterPosition(tx, projectId), null);
          const chapter = await repo.insertChapter(tx, { projectId, title, description, position });
          await repo.touchProject(tx, projectId);
          return chapter;
        }),
      ),

    /** Título, descripción y «sin número»: solo cambia lo que viene. */
    updateChapter,

    renameChapter: (userId: string, chapterId: string, title: string) => updateChapter(userId, chapterId, { title }),

    /** Borrado suave: el capítulo y sus escenas vivas van a la papelera (ADR 0008). */
    deleteChapter: async (userId: string, chapterId: string) => {
      await purgeExpired(userId);
      return as(userId, async (tx) => {
        const deletedAt = await repo.markChapterDeleted(tx, chapterId);
        if (!deletedAt) throw notFound("Capítulo");
        const sceneIds = await repo.markChapterScenesDeleted(tx, chapterId);
        return { id: chapterId, deletedAt, restorableUntil: restorableUntil(deletedAt), sceneIds };
      });
    },

    /** Restaura el capítulo y las escenas que se borraron con él (no las borradas antes). */
    restoreChapter: async (userId: string, chapterId: string) => {
      await purgeExpired(userId);
      return retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const gone = await repo.getDeletedChapter(tx, chapterId, TRASH_RETENTION_SECONDS);
          if (!gone) throw notFound("Capítulo");
          await repo.lockProject(tx, gone.project_id);
          const slot = await repo.chapterSlot(tx, gone.project_id, gone.position);
          const position = restoredPosition(gone.position, slot);
          if (!(await repo.restoreChapterRow(tx, chapterId, position, TRASH_RETENTION_SECONDS))) throw notFound("Capítulo");
          const scenes = await repo.restoreChapterScenes(tx, chapterId);
          // Las menciones se re-sincronizan desde el contenido: pudieron cambiar mientras estaban borradas (ADR 0008).
          for (const scene of scenes) await syncSceneFromDoc(tx, scene.id, scene.project_id, scene.content);
          return { id: chapterId, position, sceneIds: scenes.map((s) => s.id) };
        }),
      );
    },

    moveChapter: (userId: string, chapterId: string, target: MoveTarget) =>
      retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const chapter = await repo.getChapter(tx, chapterId);
          if (!chapter) throw notFound("Capítulo");
          await repo.lockProject(tx, chapter.project_id);
          const neighbor = async (id: string | null) => {
            if (!id) return null;
            const n = await repo.getChapterNeighbor(tx, id);
            if (!n || n.parent_id !== chapter.project_id || n.id === chapter.id) {
              throw new ManuscriptError("invalid_move", "Los capítulos vecinos deben ser otros capítulos del mismo libro.");
            }
            if (n.deleted) throw staleMove(); // la vista del cliente no sabe que ese capítulo ya está en la papelera
            return n;
          };
          if (!target.afterId && !target.beforeId) throw new ManuscriptError("invalid_move", "Indica afterId o beforeId.");
          const after = await neighbor(target.afterId);
          const before = await neighbor(target.beforeId);
          assertContiguous(await repo.nextChapterId(tx, chapter.project_id, chapter.id, after?.position ?? null), before);
          const position = generateKeyBetween(after?.position ?? null, before?.position ?? null);
          await repo.setChapterPosition(tx, chapterId, position);
          return { ...chapter, position };
        }),
      ),

    // --- Escenas -------------------------------------------------------------------------
    createScene: (userId: string, chapterId: string, title: string) =>
      retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const chapter = await repo.lockChapter(tx, chapterId);
          if (!chapter) throw notFound("Capítulo");
          const position = generateKeyBetween(await repo.lastScenePosition(tx, chapterId), null);
          const scene = await repo.insertScene(tx, { projectId: chapter.project_id, chapterId, title, position });
          await repo.touchProject(tx, chapter.project_id);
          return scene;
        }),
      ),

    getScene: (userId: string, sceneId: string) => as(userId, (tx) => sceneOrThrow(tx, sceneId)),

    updateSceneMeta: (userId: string, sceneId: string, meta: { title?: string; synopsis?: string }) =>
      as(userId, async (tx) => {
        if (!(await repo.updateSceneMeta(tx, sceneId, meta))) throw notFound("Escena");
        return sceneOrThrow(tx, sceneId);
      }),

    /**
     * Autoguardado con bloqueo optimista. baseVersion es la versión que el editor tenía al empezar a
     * escribir; si otra pestaña o dispositivo guardó antes, no se sobrescribe nada (version_conflict).
     */
    saveContent: async (userId: string, sceneId: string, input: { content: unknown; baseVersion: number }) => {
      const content = parseDoc(input.content); // async: un documento inválido es una promesa rechazada, no un throw
      return as(userId, async (tx) => {
        const text = await currentText(tx, content);
        const saved = await repo.saveSceneContent(tx, sceneId, input.baseVersion, content, text);
        if (!saved) {
          const current = await repo.currentSceneVersion(tx, sceneId);
          if (current === null) throw notFound("Escena");
          throw new ManuscriptError("version_conflict", "La escena se guardó desde otro lugar.", { currentVersion: current });
        }
        const autoVersionCreated = await repo.insertAutoVersionIfDue(tx, sceneId, content, intervalSeconds);
        const scene = await sceneOrThrow(tx, sceneId);
        // Primero se bloquea el libro (serializa con meter/sacar de saga) y luego se sincronizan las menciones.
        await repo.touchProject(tx, scene.project_id);
        const { ignored } = await syncSceneFromDoc(tx, sceneId, scene.project_id, content);
        return {
          version: saved.version, updatedAt: saved.updated_at, wordCount: countWords(text), autoVersionCreated,
          ignoredMentions: ignored,
        };
      });
    },

    /** Por ahora solo dentro del mismo capítulo (mover entre capítulos depende de la entrevista). */
    moveScene: (userId: string, sceneId: string, target: MoveTarget) =>
      retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const scene = await sceneOrThrow(tx, sceneId);
          await repo.lockChapter(tx, scene.chapter_id);
          const neighbor = async (id: string | null) => {
            if (!id) return null;
            const n = await repo.getSceneNeighbor(tx, id);
            if (!n || n.id === scene.id) throw new ManuscriptError("invalid_move", "Escena vecina inválida.");
            if (n.parent_id !== scene.chapter_id) {
              throw new ManuscriptError("invalid_move", "Mover escenas entre capítulos todavía no está disponible.");
            }
            if (n.deleted) throw staleMove(); // la vista del cliente no sabe que esa escena ya está en la papelera
            return n;
          };
          if (!target.afterId && !target.beforeId) throw new ManuscriptError("invalid_move", "Indica afterId o beforeId.");
          const after = await neighbor(target.afterId);
          const before = await neighbor(target.beforeId);
          assertContiguous(await repo.nextSceneId(tx, scene.chapter_id, scene.id, after?.position ?? null), before);
          const position = generateKeyBetween(after?.position ?? null, before?.position ?? null);
          await repo.setScenePosition(tx, sceneId, position);
          return { id: sceneId, chapterId: scene.chapter_id, position };
        }),
      ),

    /** Borrado suave: la escena va a la papelera con su texto, versiones y menciones (ADR 0008). */
    deleteScene: async (userId: string, sceneId: string) => {
      await purgeExpired(userId);
      return as(userId, async (tx) => {
        const deletedAt = await repo.markSceneDeleted(tx, sceneId);
        if (!deletedAt) throw notFound("Escena");
        return { id: sceneId, deletedAt, restorableUntil: restorableUntil(deletedAt) };
      });
    },

    /** Si su capítulo sigue borrado: chapter_deleted (hay que restaurar primero el capítulo). */
    restoreScene: async (userId: string, sceneId: string) => {
      await purgeExpired(userId);
      return retryOnPositionClash(() =>
        as(userId, async (tx) => {
          const gone = await repo.getDeletedScene(tx, sceneId, TRASH_RETENTION_SECONDS);
          if (!gone) throw notFound("Escena");
          // El capítulo siempre existe (la FK lo exige): si no está vivo, es que está en la papelera.
          if (!(await repo.lockChapter(tx, gone.chapter_id))) {
            throw new ManuscriptError("chapter_deleted", "El capítulo de esta escena está en la papelera. Restáuralo primero.");
          }
          const slot = await repo.sceneSlot(tx, gone.chapter_id, gone.position);
          const position = restoredPosition(gone.position, slot);
          const restored = await repo.restoreSceneRow(tx, sceneId, position, TRASH_RETENTION_SECONDS);
          if (!restored) throw notFound("Escena");
          // Mismo orden que el autoguardado: la escena y luego el libro, antes de sincronizar las menciones.
          await repo.lockProject(tx, gone.project_id);
          await syncSceneFromDoc(tx, sceneId, gone.project_id, restored.content);
          return { id: sceneId, chapterId: gone.chapter_id, position };
        }),
      );
    },

    /** Papelera del libro: lo borrado que sigue dentro del plazo, lo más reciente primero. */
    listTrash: async (userId: string, projectId: string) => {
      await purgeExpired(userId);
      return as(userId, async (tx) => {
        if (!(await repo.getProject(tx, projectId))) throw notFound("Libro");
        const [chapters, scenes] = await Promise.all([
          repo.listDeletedChapters(tx, projectId, TRASH_RETENTION_SECONDS),
          repo.listDeletedScenes(tx, projectId, TRASH_RETENTION_SECONDS),
        ]);
        return {
          chapters: chapters.map((c) => ({
            id: c.id, title: c.title, deletedAt: c.deleted_at, restorableUntil: restorableUntil(c.deleted_at),
            // Las que se borraron con el capítulo vuelven con él.
            scenes: scenes.filter((s) => s.deleted_with_chapter && s.chapter_id === c.id).map((s) => ({ id: s.id, title: s.title })),
          })),
          scenes: scenes.filter((s) => !s.deleted_with_chapter).map((s) => ({
            id: s.id, title: s.title, deletedAt: s.deleted_at, restorableUntil: restorableUntil(s.deleted_at),
            chapter: { id: s.chapter_id, title: s.chapter_title, deleted: s.chapter_deleted },
          })),
        };
      });
    },

    // --- Historial -----------------------------------------------------------------------
    listVersions: (userId: string, sceneId: string) =>
      as(userId, async (tx) => {
        await sceneOrThrow(tx, sceneId);
        return repo.listVersions(tx, sceneId);
      }),

    createManualVersion: (userId: string, sceneId: string) =>
      as(userId, async (tx) => repo.insertVersion(tx, sceneId, (await sceneOrThrow(tx, sceneId)).content, "manual")),

    getVersion: (userId: string, sceneId: string, versionId: string) =>
      as(userId, async (tx) => (await repo.getVersion(tx, sceneId, versionId)) ?? Promise.reject(notFound("Versión"))),

    /** Restaurar no destruye nada: antes se guarda una copia del estado actual. */
    restoreVersion: (userId: string, sceneId: string, versionId: string, baseVersion: number) =>
      as(userId, async (tx) => {
        const version = await repo.getVersion(tx, sceneId, versionId);
        if (!version) throw notFound("Versión");
        const scene = await sceneOrThrow(tx, sceneId);
        if (scene.version !== baseVersion) {
          throw new ManuscriptError("version_conflict", "La escena cambió desde otro lugar.", { currentVersion: scene.version });
        }
        await repo.insertVersion(tx, sceneId, scene.content, "auto");
        const text = await currentText(tx, version.content);
        const saved = await repo.saveSceneContent(tx, sceneId, baseVersion, version.content, text);
        if (!saved) throw new ManuscriptError("version_conflict", "La escena cambió desde otro lugar.");
        await repo.touchProject(tx, scene.project_id);
        const { ignored } = await syncSceneFromDoc(tx, sceneId, scene.project_id, version.content);
        return { version: saved.version, content: version.content, wordCount: countWords(text), ignoredMentions: ignored };
      }),
  };
}

export type ManuscriptService = ReturnType<typeof createManuscriptService>;
