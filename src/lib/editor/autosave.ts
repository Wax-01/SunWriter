// Autoguardado de una escena: máquina de estados y cola. Un guardado a la vez, copia local mientras el servidor
// no confirme y reintentos espaciados. El reloj, la red y la copia local se inyectan (ADR 0010).
import type { ApiError } from "@/i18n/auth-errors";
import type { ManuscriptApi } from "@/lib/manuscript/client";
import type { DocNode } from "@/server/manuscript/content";
import { outcomeUnknown } from "../api/client";
import { sameDocument, type CopyProgress } from "./conflict";
import { draftKey, TIMED_OUT, within, type DraftStore } from "./drafts";

/** Pausa tras la que se guarda. */
export const SAVE_DELAY = 1500;
/** Si no se para de escribir, se guarda como mucho cada tanto. */
export const SAVE_MAX_WAIT = 10_000;
/** Retraso de la copia local tras un cambio. */
export const DRAFT_DELAY = 300;
export const RETRY_DELAYS = [2000, 4000, 8000, 16_000, 30_000];
const MAX_UNCONFIRMED = 10;

export type SaveStatus =
  | "saved"
  | "pending"
  | "saving"
  | "offline"
  | "error"
  /** La sesión venció. */
  | "unauthenticated"
  /** La escena está borrada. */
  | "gone"
  /** El servidor no acepta este texto (muy grande o mal formado): no se reintenta hasta que cambie. */
  | "rejected"
  | "conflict";

export type SaverState = {
  status: SaveStatus;
  /** Hay texto que el servidor no confirmó. */
  dirty: boolean;
  /** El texto del servidor, mientras hay conflicto. */
  conflict: { content: DocNode; version: number } | null;
  error: ApiError | null;
};

export type Clock = {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
};

const systemClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type SaverDeps = {
  userId: string;
  tabId: string;
  api: Pick<ManuscriptApi, "saveContent" | "getScene">;
  drafts: DraftStore;
  clock?: Clock;
  isOnline?: () => boolean;
  /** El servidor confirmó un texto. Sin `ignoredMentions`: se supo al leer la escena y no constan. */
  onSaved?: (sceneId: string, saved: { version: number; wordCount: number; ignoredMentions?: string[] }) => void;
};

export type SceneSaver = ReturnType<typeof createSceneSaver>;

export function createSceneSaver(deps: SaverDeps, sceneId: string, version: number) {
  const clock = deps.clock ?? systemClock;
  const isOnline = deps.isOnline ?? (() => true);
  const key = draftKey(deps.userId, sceneId, deps.tabId);

  let baseVersion = version;
  let snapshot: (() => DocNode) | null = null;
  let cached: DocNode | null = null;
  let revision = 0;
  let savedRevision = 0;
  let sent: DocNode | null = null;
  /** Envíos sin respuesta desde la última confirmación: alguno pudo llegar. */
  let unconfirmed: DocNode[] = [];
  let attempts = 0;
  let inFlight: Promise<unknown> | null = null;
  let disposed = false;
  let copy: CopyProgress | undefined;

  const timers: Record<"debounce" | "max" | "retry" | "draft", unknown> = { debounce: null, max: null, retry: null, draft: null };
  const stop = (...names: (keyof typeof timers)[]) => {
    for (const name of names) {
      if (timers[name] !== null) clock.clear(timers[name]);
      timers[name] = null;
    }
  };
  const start = (name: keyof typeof timers, ms: number, fn: () => void) => {
    stop(name);
    timers[name] = clock.set(() => {
      timers[name] = null;
      fn();
    }, ms);
  };

  let state: SaverState = { status: "saved", dirty: false, conflict: null, error: null };
  const listeners = new Set<() => void>();
  function update(patch: Partial<SaverState>) {
    const next = { ...state, ...patch, dirty: revision !== savedRevision };
    if (Object.entries(next).every(([k, v]) => state[k as keyof SaverState] === v)) return;
    state = next;
    for (const listener of listeners) listener();
  }

  const latest = (): DocNode | null => {
    if (!cached && snapshot) cached = snapshot();
    return cached;
  };

  // El almacén aplica escrituras y borrados en el orden en que se piden: aquí se piden en el acto y el guardado en
  // el servidor nunca los espera. Sin almacenamiento (modo privado, cuota) queda el aviso del navegador al cerrar.

  /** false: la copia no se pudo escribir. */
  function writeDraft(): Promise<boolean> {
    stop("draft");
    const content = latest();
    if (disposed || !content || revision === savedRevision) return Promise.resolve(true);
    return deps.drafts
      .put({
        key, userId: deps.userId, sceneId, tabId: deps.tabId, baseVersion, content,
        sentContent: sent ?? unconfirmed.at(-1), copy: copy && { ...copy }, updatedAt: clock.now(),
      })
      .then(() => true, () => false);
  }

  const removeDraft = () => deps.drafts.remove(key).catch(() => {});

  /** Como `writeDraft`, pero sin esperar sin fin. */
  const writeDraftInTime = async () => (await within(writeDraft())) === true;

  const blocked = () => state.status === "conflict" || state.status === "gone" || state.status === "rejected";

  function scheduleSave() {
    if (timers.retry !== null) return; // ya hay un reintento en marcha: no se adelanta por seguir escribiendo
    start("debounce", SAVE_DELAY, () => void send());
    if (timers.max === null) start("max", SAVE_MAX_WAIT, () => void send());
  }

  function scheduleRetry(retryAfterSeconds?: number) {
    const delay = retryAfterSeconds ? retryAfterSeconds * 1000 : RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length - 1)];
    attempts++;
    start("retry", delay, () => void send());
  }

  function send(): Promise<unknown> {
    if (inFlight) return inFlight;
    if (disposed || blocked() || revision === savedRevision) return Promise.resolve();
    stop("debounce", "max", "retry");
    if (!isOnline()) {
      update({ status: "offline" });
      void writeDraft();
      return Promise.resolve();
    }
    inFlight = attempt().finally(() => {
      inFlight = null;
    });
    return inFlight;
  }

  async function attempt(): Promise<unknown> {
    const sending = revision;
    const content = latest()!;
    sent = content;
    update({ status: "saving" });
    void writeDraft(); // en camino queda anotado; el envío no espera
    const result = await deps.api.saveContent(sceneId, content, baseVersion);
    if (disposed) return;
    if (result.ok) return confirmed(sending, result.data.version, result.data.wordCount, result.data.ignoredMentions);

    let error = result.error;
    if (error.code === "version_conflict") {
      const current = await deps.api.getScene(sceneId);
      if (disposed) return;
      if (current.ok) {
        const server = current.data;
        // La respuesta de un guardado anterior se perdió: el servidor tiene justo lo que mandamos.
        if (sameDocument(server.content, content)) return confirmed(sending, server.version, server.word_count);
        if (unconfirmed.some((doc) => sameDocument(server.content, doc))) {
          baseVersion = server.version;
          unconfirmed = [];
          sent = null;
          return attempt();
        }
        sent = null;
        update({ status: "conflict", conflict: { content: server.content, version: server.version }, error: null });
        void writeDraft();
        return;
      }
      error = current.error;
    }

    sent = null;
    if (outcomeUnknown(result.error)) unconfirmed = [...unconfirmed, content].slice(-MAX_UNCONFIRMED);
    if (error.code === "network") {
      update({ status: "offline", error });
      scheduleRetry();
    } else if (error.status === 401) {
      update({ status: "unauthenticated", error });
    } else if (error.status === 404) {
      update({ status: "gone", error });
    } else if (error.status === 413 || error.code === "invalid_document") {
      // Si el texto cambió mientras se enviaba, el nuevo merece su intento.
      if (revision === sending) update({ status: "rejected", error });
      else {
        update({ status: "pending", error: null });
        scheduleSave();
      }
    } else {
      update({ status: "error", error });
      scheduleRetry(error.retryAfterSeconds);
    }
    void writeDraft();
  }

  async function confirmed(sending: number, nextVersion: number, wordCount: number, ignoredMentions?: string[]) {
    baseVersion = nextVersion;
    savedRevision = sending;
    sent = null;
    unconfirmed = [];
    attempts = 0;
    copy = undefined;
    const clean = revision === savedRevision;
    deps.onSaved?.(sceneId, { version: nextVersion, wordCount, ignoredMentions });
    if (clean) {
      // La copia se borra solo cuando el servidor confirma este mismo texto.
      stop("draft", "debounce", "max", "retry");
      void removeDraft();
      update({ status: "saved", conflict: null, error: null });
    } else {
      update({ status: "pending", conflict: null, error: null });
      void writeDraft(); // con la versión nueva como base
      if (timers.debounce === null) scheduleSave();
    }
  }

  async function flush(): Promise<void> {
    if (inFlight) await inFlight;
    await send();
  }

  return {
    sceneId,
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** El texto más nuevo conocido; null si no se cambió nada desde que se abrió. */
    content: latest,
    version: () => baseVersion,

    /** El autor cambió el texto. `next` se llama solo al copiar o guardar, no en cada tecla. */
    change(next: () => DocNode) {
      if (disposed) return;
      snapshot = next;
      cached = null;
      revision++;
      if (timers.draft === null) start("draft", DRAFT_DELAY, () => void writeDraft());
      if (state.status === "conflict" || state.status === "gone") return update({});
      if (state.status === "offline" || state.status === "error") {
        update({});
      } else {
        update({ status: inFlight ? "saving" : "pending", error: null });
      }
      scheduleSave();
    },

    /** Guarda ya lo pendiente, sin esperar la pausa (cambio de escena, pestaña oculta). */
    flush,

    /**
     * Anota lo escrito hasta ahora; la función que devuelve lo guarda. false: no se pudo. Lo que se escriba después
     * no cuenta: ni se espera a que se guarde ni hace que falle.
     */
    upToNow(): () => Promise<boolean> {
      const wanted = revision;
      return async () => {
        if (savedRevision < wanted) await flush();
        return savedRevision >= wanted;
      };
    },

    /** Escribe ya la copia local. false: no se pudo, o no dio tiempo. */
    flushDraft: writeDraftInTime,

    setOnline(online: boolean) {
      if (disposed || blocked()) return;
      if (!online) {
        update({ status: "offline" });
      } else if (revision !== savedRevision) {
        attempts = 0;
        stop("retry");
        void send();
      } else {
        update({ status: "saved", error: null });
      }
    },

    /** Vuelve a intentarlo ya (botón «Reintentar», o la escena se restauró). */
    async retry(): Promise<void> {
      if (state.status === "conflict") return;
      stop("retry");
      update({ status: revision === savedRevision ? "saved" : "pending", error: null });
      await send();
    },

    /** Al abrir: una copia local escrita sobre otra versión que la del servidor. */
    openConflict(
      content: DocNode,
      draftBase: number,
      server: { content: DocNode; version: number },
      copied?: CopyProgress,
    ): Promise<boolean> {
      copy = copied;
      snapshot = () => content;
      cached = content;
      revision++;
      // La copia conserva su versión de origen: si se recarga sin decidir, vuelve a ser un conflicto.
      baseVersion = draftBase;
      update({ status: "conflict", conflict: server });
      return writeDraftInTime();
    },

    /** El servidor volvió a cambiar mientras se decidía: se enseña el texto nuevo. */
    refreshConflict(server: { content: DocNode; version: number }) {
      if (state.status === "conflict") update({ conflict: server });
    },

    /** El avance de «Guardar la mía como escena nueva»; se guarda con la copia local. */
    copyProgress: (): CopyProgress => (copy ??= {}),
    saveCopyProgress: writeDraftInTime,

    /** «Quedarme con la mía»: escribe encima de `nextVersion`, ya copiada al historial. */
    async overwrite(nextVersion: number): Promise<void> {
      baseVersion = nextVersion;
      unconfirmed = [];
      update({ status: "pending", conflict: null, error: null });
      await send();
    },

    /** El texto ya está a salvo en otro sitio (o no hay que conservarlo): borra la copia y se apaga. */
    async discard(): Promise<void> {
      disposed = true;
      stop("debounce", "max", "retry", "draft");
      await within(removeDraft());
    },

    /** Deja de trabajar sin tocar la copia local. */
    dispose() {
      disposed = true;
      stop("debounce", "max", "retry", "draft");
    },
  };
}

/** Los autoguardados de una cuenta, uno por escena. Viven aunque se cambie de escena o de página. */
export function createSaverRegistry(deps: SaverDeps) {
  const savers = new Map<string, SceneSaver>();
  return {
    userId: deps.userId,
    get: (sceneId: string) => savers.get(sceneId),
    all: () => [...savers.values()],
    hasPending: () => [...savers.values()].some((s) => s.getState().dirty),
    /**
     * El autoguardado que sabe más que una lectura del servidor de versión `version`: tiene texto sin confirmar, o
     * confirmó una versión posterior mientras la lectura estaba en camino. Abrir la escena debe usar el suyo.
     */
    newerThan(sceneId: string, version: number): SceneSaver | null {
      const saver = savers.get(sceneId);
      return saver && saver.content() && (saver.getState().dirty || saver.version() > version) ? saver : null;
    },
    /** Uno nuevo sobre `version`, que reemplaza al que hubiera (y que no debe tener nada pendiente). */
    create(sceneId: string, version: number): SceneSaver {
      savers.get(sceneId)?.dispose();
      const saver = createSceneSaver(deps, sceneId, version);
      savers.set(sceneId, saver);
      return saver;
    },
    async discard(sceneId: string) {
      const saver = savers.get(sceneId);
      savers.delete(sceneId);
      await saver?.discard();
    },
    dispose() {
      for (const saver of savers.values()) saver.dispose();
      savers.clear();
    },
  };
}

export type SaverRegistry = ReturnType<typeof createSaverRegistry>;

/**
 * Antes de cerrar sesión: guarda lo pendiente, incluidas las copias que dejaron pestañas cerradas y todavía
 * encajan con el servidor. Devuelve cuántas escenas quedan con texto sin guardar.
 */
export async function savePendingForLogout(input: {
  userId: string;
  tabId: string;
  registry: SaverRegistry | null;
  api: Pick<ManuscriptApi, "saveContent" | "getScene">;
  drafts: DraftStore;
  /** null: no se pudo saber qué pestañas siguen abiertas. */
  liveTabs: Set<string> | null;
}): Promise<{ unsaved: number; /** No se pudieron revisar las copias. */ unread: boolean }> {
  const { userId, tabId, registry, api, drafts } = input;
  await Promise.all((registry?.all() ?? []).map((saver) => saver.flush()));
  const unsaved = new Set((registry?.all() ?? []).filter((s) => s.getState().dirty).map((s) => s.sceneId));

  const listed = await within(drafts.listForUser(userId)).catch(() => []);
  if (listed === TIMED_OUT || !input.liveTabs) return { unsaved: unsaved.size, unread: true };
  const live = input.liveTabs;
  const remove = (key: string) => void drafts.remove(key).catch(() => {});
  for (const draft of listed.sort((a, b) => b.updatedAt - a.updatedAt)) {
    // La copia de esta pestaña ya la cuenta su autoguardado.
    if (draft.tabId === tabId && registry?.get(draft.sceneId)) continue;
    // Otra pestaña abierta: la guarda ella; aquí no se escribe por encima.
    if (live.has(draft.tabId) && draft.tabId !== tabId) {
      unsaved.add(draft.sceneId);
      continue;
    }
    const current = await api.getScene(draft.sceneId);
    if (current.ok && sameDocument(current.data.content, draft.content)) {
      remove(draft.key);
      continue;
    }
    if (current.ok && current.data.version === draft.baseVersion) {
      const saved = await api.saveContent(draft.sceneId, draft.content, draft.baseVersion);
      if (saved.ok) {
        remove(draft.key);
        continue;
      }
    }
    unsaved.add(draft.sceneId);
  }
  return { unsaved: unsaved.size, unread: false };
}

/** Borra las copias locales de la cuenta (al cerrar sesión). false: no consta que se borraran. */
export async function clearDrafts(drafts: DraftStore, userId: string): Promise<boolean> {
  try {
    const all = await within(drafts.listForUser(userId));
    if (all === TIMED_OUT) return false;
    return (await within(Promise.all(all.map((d) => drafts.remove(d.key))))) !== TIMED_OUT;
  } catch {
    return false;
  }
}
