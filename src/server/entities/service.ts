// Casos de uso de las fichas de personaje y lugar y de la plantilla de campos del autor.
// Todo corre dentro de withUser(): RLS aísla a cada escritor. Editar fichas no toca el
// updated_at del libro: las fichas no son el manuscrito.
import type { Sql, TransactionSql } from "postgres";
import { withUser } from "../db/with-user";
import { docToText } from "../manuscript/content";
import { listEntityAppearances, listSceneContents, rewriteSceneTexts } from "../mentions/repository";
import { createSearchGuard, type SearchGuardOptions } from "../search/limits";
import { loadCharTable, normalizeText } from "../search/repository";
import { cleanQuery, containsWholeWord, likeContains, normalizeWithMap } from "../search/text";
import * as repo from "./repository";
import {
  InvalidExtraError, InvalidTemplateError, KIND_FIELDS, mergeExtra, resolveTemplate,
  type CreateEntityInput, type EntityKind, type SaveTemplateInput, type UpdateEntityInput,
} from "./schemas";

export type EntityErrorCode = "not_found" | "version_conflict" | "invalid_input" | "invalid_extra" | "invalid_template";

export class EntityError extends Error {
  constructor(readonly code: EntityErrorCode, message: string, readonly details?: unknown) {
    super(message);
  }
}

const notFound = (message: string) => new EntityError("not_found", message);
const conflict = (what: string, currentVersion: number) =>
  new EntityError("version_conflict", `${what} se guardó desde otro lugar.`, { currentVersion });

type TypeField = (typeof KIND_FIELDS)[EntityKind][number];

/** Ficha tal como sale de la API: solo los campos de su tipo. */
function toEntity(row: repo.EntityRow) {
  const { id, kind, project_id, series_id, name, extra, version, created_at, updated_at } = row;
  const fields = Object.fromEntries(KIND_FIELDS[kind].map((f) => [f, row[f]])) as Partial<
    Pick<repo.EntityRow, TypeField>
  >;
  return { id, kind, project_id, series_id, name, ...fields, extra, version, created_at, updated_at };
}

/** Cómo aparece una ficha en una escena: con `@`, escrita a mano, o las dos. */
export type FoundBy = ("mention" | "text")[];

const CONTENT_BATCH = 100;

/**
 * De esas escenas, en cuáles está el nombre escrito a mano. El texto de las menciones se quita (se cambia por
 * un salto de línea): la de otra ficha con el mismo nombre no cuenta.
 */
async function handwrittenIn(tx: TransactionSql, sceneIds: string[], needle: string): Promise<Set<string>> {
  const found = new Set<string>();
  for (let from = 0; from < sceneIds.length; from += CONTENT_BATCH) {
    const scenes = (await listSceneContents(tx, sceneIds.slice(from, from + CONTENT_BATCH)))
      .map((s) => ({ id: s.id, text: docToText(s.content, () => "\n") }));
    const table = await loadCharTable(tx, scenes.map((s) => s.text));
    for (const s of scenes) {
      if (containsWholeWord(normalizeWithMap(s.text, table).normalized, needle)) found.add(s.id);
    }
  }
  return found;
}

export function createEntityService({ sql, ...searchOptions }: { sql: Sql } & SearchGuardOptions) {
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(sql, userId, fn);
  // Las apariciones leen texto como la búsqueda: comparten su límite y su tiempo máximo.
  const guarded = createSearchGuard(sql, searchOptions);

  /** Valida `patch` contra la plantilla actual del tipo (en la misma transacción) y lo fusiona. */
  async function mergedExtra(
    tx: TransactionSql, kind: EntityKind, current: Record<string, string>,
    patch: Record<string, string | null> | undefined,
  ) {
    if (!patch || Object.keys(patch).length === 0) return current;
    const template = await repo.getTemplate(tx, kind, { lock: true });
    try {
      return mergeExtra(current, patch, template?.fields ?? []);
    } catch (err) {
      if (err instanceof InvalidExtraError) throw new EntityError("invalid_extra", err.message);
      throw err;
    }
  }

  async function insert(
    tx: TransactionSql, owner: { project_id: string } | { series_id: string }, input: CreateEntityInput,
  ) {
    const fields: Partial<Record<TypeField, string | null>> = input;
    const row = await repo.insertEntity(tx, owner, input.kind, {
      name: input.name,
      description: fields.description ?? null,
      age: fields.age ?? null,
      appearance: fields.appearance ?? null,
      personality: fields.personality ?? null,
      origin: fields.origin ?? null,
      extra: await mergedExtra(tx, input.kind, {}, input.extra),
    });
    return toEntity(row);
  }

  async function projectOrThrow(tx: TransactionSql, id: string) {
    const project = await repo.findProject(tx, id);
    if (!project) throw notFound("Libro no encontrado.");
    return project;
  }

  async function seriesOrThrow(tx: TransactionSql, id: string) {
    if (!(await repo.seriesExists(tx, id))) throw notFound("Saga no encontrada.");
  }

  async function entityOrThrow(tx: TransactionSql, id: string) {
    const row = await repo.getEntity(tx, id);
    if (!row) throw notFound("Ficha no encontrada.");
    return row;
  }

  return {
    // --- Fichas --------------------------------------------------------------------------
    listProjectEntities: (userId: string, projectId: string, kind?: EntityKind) =>
      as(userId, async (tx) => {
        await projectOrThrow(tx, projectId);
        return (await repo.listByProject(tx, projectId, kind)).map(toEntity);
      }),

    listSeriesEntities: (userId: string, seriesId: string, kind?: EntityKind) =>
      as(userId, async (tx) => {
        await seriesOrThrow(tx, seriesId);
        return (await repo.listBySeries(tx, seriesId, kind)).map(toEntity);
      }),

    /** Fichas que se pueden usar en un libro: las suyas y las de su saga, con su origen. */
    listAvailableEntities: (userId: string, projectId: string, kind?: EntityKind) =>
      as(userId, async (tx) => {
        const { series_id } = await projectOrThrow(tx, projectId);
        return (await repo.listAvailable(tx, projectId, series_id, kind)).map((row) => ({
          ...toEntity(row),
          source: row.project_id ? ("project" as const) : ("series" as const),
        }));
      }),

    createProjectEntity: (userId: string, projectId: string, input: CreateEntityInput) =>
      as(userId, async (tx) => {
        await projectOrThrow(tx, projectId);
        return insert(tx, { project_id: projectId }, input);
      }),

    createSeriesEntity: (userId: string, seriesId: string, input: CreateEntityInput) =>
      as(userId, async (tx) => {
        await seriesOrThrow(tx, seriesId);
        return insert(tx, { series_id: seriesId }, input);
      }),

    getEntity: (userId: string, entityId: string) =>
      as(userId, async (tx) => toEntity(await entityOrThrow(tx, entityId))),

    /**
     * ¿En qué escenas aparece la ficha? Con `@` o con el nombre completo escrito a mano (palabra entera).
     * Escenas en orden de lectura, agrupadas por libro (en el orden de la saga para una ficha de saga). Se
     * omiten los libros sin apariciones.
     */
    listEntityScenes: (userId: string, entityId: string) =>
      guarded(userId, async (tx) => {
        const row = await entityOrThrow(tx, entityId);
        const books: {
          id: string; title: string;
          scenes: {
            id: string; title: string; synopsis: string; chapter: { id: string; title: string }; foundBy: FoundBy;
          }[];
        }[] = [];
        const needle = await normalizeText(tx, cleanQuery(row.name));
        const rows = await listEntityAppearances(tx, row, needle ? likeContains(needle) : null);
        // search_text incluye las menciones: sirve para descartar sin traer el documento.
        const candidates = rows.filter((r) => r.search_text !== null && containsWholeWord(r.search_text, needle));
        const handwritten = await handwrittenIn(tx, candidates.map((r) => r.scene_id), needle);
        for (const r of rows) {
          const foundBy: FoundBy = [
            ...(r.mentioned ? ["mention" as const] : []), ...(handwritten.has(r.scene_id) ? ["text" as const] : []),
          ];
          if (foundBy.length === 0) continue;
          let book = books.at(-1);
          if (book?.id !== r.book_id) {
            book = { id: r.book_id, title: r.book_title, scenes: [] };
            books.push(book);
          }
          book.scenes.push({
            id: r.scene_id, title: r.scene_title, synopsis: r.synopsis,
            chapter: { id: r.chapter_id, title: r.chapter_title }, foundBy,
          });
        }
        const { id, kind, name, project_id, series_id } = row;
        return { entity: { id, kind, name, project_id, series_id }, books };
      }),

    /** Edición parcial con bloqueo optimista: nunca pisa lo guardado desde otro lugar. */
    updateEntity: (userId: string, entityId: string, input: UpdateEntityInput) =>
      as(userId, async (tx) => {
        const current = await entityOrThrow(tx, entityId);
        const { baseVersion, extra, ...changes } = input;
        const allowed: readonly string[] = ["name", ...KIND_FIELDS[current.kind]];
        const foreign = Object.entries(changes).filter(([f, v]) => v !== undefined && !allowed.includes(f));
        if (foreign.length > 0) {
          throw new EntityError("invalid_input", "Datos inválidos.",
            foreign.map(([field]) => ({ field, message: "Este campo no existe en este tipo de ficha." })));
        }
        // La fusión de abajo parte de la fila leída: solo vale si es la versión que el cliente conoce.
        if (current.version !== baseVersion) throw conflict("La ficha", current.version);
        const pick = (f: keyof typeof changes) => (changes[f] === undefined ? current[f] : changes[f]);
        const row = await repo.updateEntity(tx, entityId, baseVersion, {
          name: changes.name ?? current.name,
          description: pick("description"),
          age: pick("age"),
          appearance: pick("appearance"),
          personality: pick("personality"),
          origin: pick("origin"),
          extra: await mergedExtra(tx, current.kind, current.extra, extra),
        });
        if (!row) throw conflict("La ficha", (await entityOrThrow(tx, entityId)).version);
        // El texto que ve la búsqueda lleva el nombre nuevo (la ficha ya está bloqueada por el UPDATE).
        if (row.name !== current.name) await rewriteSceneTexts(tx, entityId);
        return toEntity(row);
      }),

    deleteEntity: (userId: string, entityId: string) =>
      as(userId, async (tx) => {
        if (!(await repo.deleteEntity(tx, entityId))) throw notFound("Ficha no encontrada.");
      }),

    // --- Plantillas ----------------------------------------------------------------------
    getTemplate: (userId: string, kind: EntityKind) =>
      as(userId, async (tx) => {
        const template = await repo.getTemplate(tx, kind);
        return { kind, fields: template?.fields ?? [], version: template?.version ?? 0 };
      }),

    /** Reemplaza la plantilla. Quitar un campo no borra los valores ya guardados en las fichas. */
    saveTemplate: (userId: string, kind: EntityKind, input: SaveTemplateInput) =>
      as(userId, async (tx) => {
        const current = await repo.getTemplate(tx, kind);
        const currentVersion = current?.version ?? 0;
        if (input.baseVersion !== currentVersion) throw conflict("La plantilla", currentVersion);
        let fields;
        try {
          fields = resolveTemplate(current?.fields ?? [], input.fields);
        } catch (err) {
          if (err instanceof InvalidTemplateError) throw new EntityError("invalid_template", err.message);
          throw err;
        }
        const saved = current
          ? await repo.updateTemplate(tx, kind, input.baseVersion, fields)
          : await repo.insertTemplate(tx, kind, fields);
        if (!saved) throw conflict("La plantilla", (await repo.getTemplate(tx, kind))?.version ?? 0);
        return { kind, fields: saved.fields, version: saved.version };
      }),
  };
}

export type EntityService = ReturnType<typeof createEntityService>;
