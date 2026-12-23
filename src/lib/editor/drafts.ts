// Copias locales del texto que el servidor todavía no confirmó. Una por cuenta, escena y pestaña, para que dos
// pestañas no se pisen. Van en IndexedDB, sin cifrar: se borran al confirmarse y al cerrar sesión (ADR 0010).
import type { DocNode } from "@/server/manuscript/content";
import { sameDocument, type CopyProgress } from "./conflict";

export type Draft = {
  key: string;
  userId: string;
  sceneId: string;
  tabId: string;
  /** Versión del servidor sobre la que se escribió. */
  baseVersion: number;
  content: DocNode;
  /** Lo que iba en camino: si el servidor tiene esto, la respuesta se perdió y no hay conflicto. */
  sentContent?: DocNode;
  /** Lo ya hecho de «Guardar la mía como escena nueva»: tras recargar se sigue con la misma escena. */
  copy?: CopyProgress;
  updatedAt: number;
};

/** `put` y `remove` se aplican en el orden en que se llaman, aunque no se espere a que terminen. */
export type DraftStore = {
  put(draft: Draft): Promise<void>;
  remove(key: string): Promise<void>;
  listForUser(userId: string): Promise<Draft[]>;
};

/** Cuánto se espera al almacenamiento antes de seguir sin él (otra pestaña puede tenerlo ocupado). */
export const DRAFT_TIMEOUT = 3000;
export const TIMED_OUT = Symbol("timed out");

/** Deja de esperar pasado `ms`. La operación no se cancela: sigue en su turno. */
export function within<T>(operation: Promise<T>, ms = DRAFT_TIMEOUT): Promise<T | typeof TIMED_OUT> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => resolve(TIMED_OUT), ms);
    operation.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export const draftKey = (userId: string, sceneId: string, tabId: string) => `${userId}|${sceneId}|${tabId}`;

export type Recovery =
  | { action: "none"; obsolete: Draft[] }
  | { action: "recover"; draft: Draft; obsolete: Draft[] }
  | { action: "conflict"; draft: Draft; obsolete: Draft[] };

/**
 * Qué hacer al abrir una escena con las copias que dejaron pestañas ya cerradas. `obsolete` son las que dicen lo
 * mismo que el servidor y se pueden borrar. De las demás se atiende la más reciente; las otras quedan para la
 * próxima vez que se abra la escena.
 */
export function decideRecovery(drafts: readonly Draft[], server: { content: DocNode; version: number }): Recovery {
  const obsolete = drafts.filter((d) => sameDocument(d.content, server.content));
  const pending = drafts.filter((d) => !obsolete.includes(d)).sort((a, b) => b.updatedAt - a.updatedAt);
  const draft = pending[0];
  if (!draft) return { action: "none", obsolete };
  const sameBase =
    draft.baseVersion === server.version ||
    Boolean(draft.sentContent && sameDocument(draft.sentContent, server.content));
  return { action: sameBase ? "recover" : "conflict", draft, obsolete };
}

export function createMemoryDraftStore(): DraftStore {
  const map = new Map<string, Draft>();
  return {
    put: async (draft) => void map.set(draft.key, structuredClone(draft)),
    remove: async (key) => void map.delete(key),
    listForUser: async (userId) => [...map.values()].filter((d) => d.userId === userId),
  };
}

const DB_NAME = "sw-drafts";
const STORE = "drafts";

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

export function createIndexedDbDraftStore(factory: IDBFactory): DraftStore {
  let opening: Promise<IDBDatabase> | null = null;
  const open = () => {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = factory.open(DB_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(STORE, { keyPath: "key" }).createIndex("userId", "userId");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch((error: unknown) => {
      opening = null;
      throw error;
    });
    return opening;
  };
  const write = async (run: (store: IDBObjectStore) => void) => {
    const tx = (await open()).transaction(STORE, "readwrite");
    run(tx.objectStore(STORE));
    // Sin esto la transacción sigue abierta hasta que el hilo vuelva a correr: con el aviso de salida en pantalla
    // no corre, y las demás pestañas se quedan esperando para leer o escribir.
    tx.commit?.();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  };
  return {
    put: (draft) => write((store) => void store.put(draft)),
    remove: (key) => write((store) => void store.delete(key)),
    listForUser: async (userId) => {
      const store = (await open()).transaction(STORE).objectStore(STORE);
      return done<Draft[]>(store.index("userId").getAll(userId));
    },
  };
}

const lockName = (tabId: string) => `sw-tab-${tabId}`;

/** Retiene un Web Lock mientras la pestaña viva: así las demás saben que sus copias siguen en uso. */
export function holdTabLock(tabId: string): void {
  void navigator.locks?.request(lockName(tabId), () => new Promise<never>(() => {}));
}

/** Pestañas abiertas. Sin Web Locks no se puede saber: se toman todas por cerradas. */
export async function liveTabs(): Promise<Set<string>> {
  const state = await navigator.locks?.query();
  const prefix = lockName("");
  return new Set((state?.held ?? []).flatMap((l) => (l.name?.startsWith(prefix) ? [l.name.slice(prefix.length)] : [])));
}
