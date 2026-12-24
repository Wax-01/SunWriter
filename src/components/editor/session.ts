// Lo que vive mientras viva la pestaña: los autoguardados, la copia local y los avisos del navegador. Está fuera
// de los componentes para que un guardado pendiente siga aunque se cambie de escena o de página.
import { createSaverRegistry, type SaverRegistry } from "@/lib/editor/autosave";
import { createIndexedDbDraftStore, createMemoryDraftStore, holdTabLock, type DraftStore } from "@/lib/editor/drafts";
import { manuscriptApi } from "@/lib/manuscript/client";

export type SavedListener = (sceneId: string, saved: { version: number; wordCount: number; ignoredMentions?: string[] }) => void;

let tabId: string | null = null;
let store: DraftStore | null = null;
let registry: SaverRegistry | null = null;
let listening = false;
const savedListeners = new Set<SavedListener>();
let leaving = false;

// Cierre de sesión hecho en otra pestaña: esta deja de escribir copias (allí se borraron), sin soltar el texto.
const CHANNEL = "sw-session";
let signedOutAt = 0;
const signedOutListeners = new Set<() => void>();
function setSignedOut(at: number) {
  signedOutAt = at;
  for (const listener of signedOutListeners) listener();
}
export const isSignedOutElsewhere = () => signedOutAt > 0;
export function onSignedOutChange(listener: () => void): () => void {
  signedOutListeners.add(listener);
  return () => void signedOutListeners.delete(listener);
}

/** Avisa a las demás pestañas de que se cerró la sesión de `userId`. */
export function announceSignOut(userId: string) {
  if (typeof BroadcastChannel === "undefined") return;
  const channel = new BroadcastChannel(CHANNEL);
  channel.postMessage({ userId });
  channel.close();
}

/** Identificador de esta carga de la página (no de la pestaña duplicada ni de la recargada). */
export function getTabId(): string {
  if (!tabId) {
    tabId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    holdTabLock(tabId);
  }
  return tabId;
}

export function getDraftStore(): DraftStore {
  store ??= typeof indexedDB === "undefined" ? createMemoryDraftStore() : createIndexedDbDraftStore(indexedDB);
  return store;
}

function listen() {
  if (listening) return;
  listening = true;
  if (typeof BroadcastChannel !== "undefined") {
    new BroadcastChannel(CHANNEL).onmessage = (event: MessageEvent<{ userId?: string }>) => {
      if (registry && event.data?.userId === registry.userId) setSignedOut(Date.now());
    };
  }
  const savers = () => registry?.all() ?? [];
  window.addEventListener("online", () => savers().forEach((s) => s.setOnline(true)));
  window.addEventListener("offline", () => savers().forEach((s) => s.setOnline(false)));
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    for (const s of savers()) {
      void s.flushDraft();
      void s.flush();
    }
  });
  window.addEventListener("beforeunload", (event) => {
    if (leaving || !registry?.hasPending()) return;
    for (const s of savers()) void s.flushDraft();
    event.preventDefault();
  });
}

const whileSignedIn = (drafts: DraftStore): DraftStore => ({
  ...drafts,
  put: (draft) => (signedOutAt ? Promise.reject(new Error("signed out")) : drafts.put(draft)),
});

export function getRegistry(userId: string): SaverRegistry {
  if (registry && registry.userId !== userId) closeSession();
  if (!registry) {
    registry = createSaverRegistry({
      userId,
      tabId: getTabId(),
      api: {
        ...manuscriptApi,
        async saveContent(id, content, baseVersion) {
          const startedAt = Date.now();
          const result = await manuscriptApi.saveContent(id, content, baseVersion);
          // Un guardado aceptado, pedido después del aviso, demuestra que se volvió a ingresar.
          if (result.ok && signedOutAt && startedAt > signedOutAt) setSignedOut(0);
          return result;
        },
      },
      drafts: whileSignedIn(getDraftStore()),
      isOnline: () => navigator.onLine,
      onSaved: (sceneId, saved) => savedListeners.forEach((listener) => listener(sceneId, saved)),
    });
    listen();
  }
  return registry;
}

export const currentRegistry = () => registry;

export function onSceneSaved(listener: SavedListener): () => void {
  savedListeners.add(listener);
  return () => void savedListeners.delete(listener);
}

/** Apaga los autoguardados (al cerrar sesión). Las copias locales se borran aparte. */
export function closeSession() {
  registry?.dispose();
  registry = null;
  signedOutAt = 0;
}

/** Sale de la página dejando el texto pendiente en la copia local, sin el aviso del navegador (ingresar de nuevo). */
export async function leaveKeepingDrafts(url: string) {
  const written = await Promise.all((registry?.all() ?? []).map((s) => s.flushDraft()));
  // Si alguna copia no se pudo escribir, el navegador avisa antes de salir.
  leaving = written.every(Boolean);
  window.location.assign(url);
}
