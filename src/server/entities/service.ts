// Casos de uso de las fichas, sus grupos y tipos. Todo corre dentro de withUser(): RLS aísla a cada escritor.
// Editar fichas no toca el updated_at del libro: las fichas no son el manuscrito.
import type { Sql, TransactionSql } from "postgres";
import type { ChapterNumbering } from "../../lib/editor/chapter-label";
import { withUser } from "../db/with-user";
import { docToText } from "../manuscript/content";
import { listEntityAppearances, listSceneContents, rewriteSceneTexts } from "../mentions/repository";
import { createSearchGuard, type SearchGuardOptions } from "../search/limits";
import { loadCharTable, normalizeText } from "../search/repository";
import { cleanQuery, containsWholeWord, likeContains, normalizeWithMap } from "../search/text";
import { conflict, EntityError, notFound } from "./errors";
import {
  createGroupUseCases, groupNotFound, projectStructureScope, seriesStructureScope, typeNotFound,
} from "./groups";
import * as repo from "./repository";
import {
  InvalidExtraError, mergeExtra, relocateValues,
  type CreateEntityInput, type TemplateField, type UpdateEntityInput,
} from "./schemas";
import { fieldNames, loadGroups, scopeOf, type Group } from "./structure";

export { EntityError, type EntityErrorCode } from "./errors";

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
  /**
   * Leer, crear y editar fichas convive entre sí, pero no con un cambio de grupos o de saga a medias: fichas y
   * grupos se leen en consultas distintas y podrían no coincidir.
   */
  const stable = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) =>
    as(userId, async (tx) => {
      await repo.lockStructure(tx, "shared");
      return fn(tx);
    });

  /** El grupo y el tipo pedidos, y la plantilla que suman. Los de otro libro o saga "no existen". */
  function templateOf(groups: Group[], groupId: string, typeId: string | null) {
    const group = groups.find((g) => g.id === groupId.toLowerCase());
    if (!group) throw groupNotFound();
    const type = typeId === null ? null : group.types.find((t) => t.id === typeId.toLowerCase());
    if (type === undefined) throw typeNotFound();
    return { group, type, fields: [...group.fields, ...(type?.fields ?? [])] };
  }

  /**
   * Fichas tal como salen de la API. `surplus` nombra los valores de campos que la ficha ya no tiene (quitados,
   * o de otro tipo o grupo).
   */
  async function toEntities(tx: TransactionSql, groups: Group[], rows: repo.EntityRow[]) {
    const names = await fieldNames(tx, groups, rows.flatMap((r) => Object.keys(r.extra)));
    return rows.map((row) => {
      const own = new Set(templateOf(groups, row.group_id, row.type_id).fields.map((f) => f.key));
      const surplus = Object.keys(row.extra).filter((key) => !own.has(key)).map((key) => {
        const known = names.get(key);
        return {
          key, label: known?.label ?? null, builtin: known?.builtin ?? null,
          type: known?.type ?? ("long_text" as const),
        };
      });
      return { ...row, surplus };
    });
  }

  const toEntity = async (tx: TransactionSql, row: repo.EntityRow) =>
    (await toEntities(tx, await loadGroups(tx, scopeOf(row)), [row]))[0];

  function mergedExtra(
    current: Record<string, string>, patch: Record<string, string | null> | undefined, template: TemplateField[],
  ) {
    try {
      return mergeExtra(current, patch ?? {}, template);
    } catch (err) {
      if (err instanceof InvalidExtraError) throw new EntityError("invalid_extra", err.message);
      throw err;
    }
  }

  async function insert(tx: TransactionSql, scope: repo.Scope, input: CreateEntityInput) {
    const groups = await loadGroups(tx, scope);
    const { group, type, fields } = templateOf(groups, input.groupId, input.typeId ?? null);
    const row = await repo.insertEntity(tx, scope, {
      name: input.name, group_id: group.id, type_id: type?.id ?? null,
      extra: mergedExtra({}, input.extra, fields),
    });
    return (await toEntities(tx, groups, [row]))[0];
  }

  async function list(tx: TransactionSql, scope: repo.Scope, groupId?: string) {
    const groups = await loadGroups(tx, scope);
    // Un grupo ajeno, de otro libro o inexistente no es "un grupo vacío".
    if (groupId !== undefined && !groups.some((g) => g.id === groupId.toLowerCase())) throw groupNotFound();
    return toEntities(tx, groups, await repo.listEntities(tx, scope, groupId));
  }

  async function entityOrThrow(tx: TransactionSql, id: string) {
    const row = await repo.getEntity(tx, id);
    if (!row) throw notFound("Ficha no encontrada.");
    return row;
  }

  return {
    ...createGroupUseCases(as, stable),

    // --- Fichas --------------------------------------------------------------------------
    /** Las que se usan en el libro: las suyas o, si está en una saga, las de la saga. */
    listProjectEntities: (userId: string, projectId: string, groupId?: string) =>
      stable(userId, async (tx) => list(tx, await projectStructureScope(tx, projectId), groupId)),

    listSeriesEntities: (userId: string, seriesId: string, groupId?: string) =>
      stable(userId, async (tx) => list(tx, await seriesStructureScope(tx, seriesId), groupId)),

    createProjectEntity: (userId: string, projectId: string, input: CreateEntityInput) =>
      stable(userId, async (tx) => insert(tx, await projectStructureScope(tx, projectId), input)),

    createSeriesEntity: (userId: string, seriesId: string, input: CreateEntityInput) =>
      stable(userId, async (tx) => insert(tx, await seriesStructureScope(tx, seriesId), input)),

    getEntity: (userId: string, entityId: string) =>
      stable(userId, async (tx) => toEntity(tx, await entityOrThrow(tx, entityId))),

    /**
     * ¿En qué escenas aparece la ficha? Con `@` o con el nombre completo escrito a mano (palabra entera).
     * Escenas en orden de lectura, agrupadas por libro (en el orden de la saga para una ficha de saga). Se
     * omiten los libros sin apariciones.
     */
    listEntityScenes: (userId: string, entityId: string) =>
      guarded(userId, async (tx) => {
        const row = await entityOrThrow(tx, entityId);
        const books: {
          id: string; title: string; withoutScenes: boolean;
          scenes: {
            id: string; title: string; synopsis: string; foundBy: FoundBy;
            chapter: { id: string; title: string; number: number | null; numbering: ChapterNumbering | null };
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
            book = { id: r.book_id, title: r.book_title, withoutScenes: r.without_scenes, scenes: [] };
            books.push(book);
          }
          book.scenes.push({
            id: r.scene_id, title: r.scene_title, synopsis: r.synopsis,
            foundBy,
            chapter: { id: r.chapter_id, title: r.chapter_title, number: r.chapter_number, numbering: r.chapter_numbering },
          });
        }
        const { id, group_id, type_id, name, project_id, series_id } = row;
        return { entity: { id, group_id, type_id, name, project_id, series_id }, books };
      }),

    /**
     * Edición parcial con bloqueo optimista: nunca pisa lo guardado desde otro lugar. Al cambiar de grupo o de
     * tipo, los valores siguen al campo de igual nombre; un cambio de grupo sin typeId deja la ficha sin tipo.
     */
    updateEntity: (userId: string, entityId: string, input: UpdateEntityInput) =>
      stable(userId, async (tx) => {
        const current = await entityOrThrow(tx, entityId);
        // La fusión de abajo parte de la fila leída: solo vale si es la versión que el cliente conoce.
        if (current.version !== input.baseVersion) throw conflict("La ficha", current.version);
        const groups = await loadGroups(tx, scopeOf(current));
        const groupId = input.groupId?.toLowerCase() ?? current.group_id;
        const typeId = input.typeId !== undefined
          ? input.typeId
          : groupId === current.group_id ? current.type_id : null;
        const { group, type, fields } = templateOf(groups, groupId, typeId);
        const moved = group.id !== current.group_id || (type?.id ?? null) !== current.type_id;
        const values = moved
          ? relocateValues(current.extra, await fieldNames(tx, groups, Object.keys(current.extra)), fields)
          : current.extra;
        const row = await repo.updateEntity(tx, entityId, input.baseVersion, {
          name: input.name ?? current.name, group_id: group.id, type_id: type?.id ?? null,
          extra: mergedExtra(values, input.extra, fields),
        });
        if (!row) throw conflict("La ficha", (await entityOrThrow(tx, entityId)).version);
        // El texto que ve la búsqueda lleva el nombre nuevo (la ficha ya está bloqueada por el UPDATE).
        if (row.name !== current.name) await rewriteSceneTexts(tx, entityId);
        return (await toEntities(tx, groups, [row]))[0];
      }),

    deleteEntity: (userId: string, entityId: string) =>
      as(userId, async (tx) => {
        if (!(await repo.deleteEntity(tx, entityId))) throw notFound("Ficha no encontrada.");
      }),
  };
}

export type EntityService = ReturnType<typeof createEntityService>;
