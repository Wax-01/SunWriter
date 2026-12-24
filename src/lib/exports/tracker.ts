// Seguimiento de las exportaciones de un libro: pedir, consultar hasta que terminen, recuperar al recargar y
// descargar. Sin React; el reloj y la red se inyectan (como el autoguardado).
import type { ApiError } from "@/i18n/auth-errors";
import { outcomeUnknown, type ApiResult, type Download } from "../api/client";
import type { Clock } from "../editor/autosave";
import type { ExportFormat, ExportJob, ExportOptions, ExportsApi } from "./client";

export const FAST_DELAY = 3000;
/** Pasado este tiempo se consulta más despacio y se avisa de que tarda. */
export const SLOW_AFTER = 2 * 60_000;
export const SLOW_DELAY = 15_000;
/** Pasado este tiempo ya no se consulta solo. */
export const GIVE_UP_AFTER = 30 * 60_000;

export type Follow = "normal" | "slow" | "stopped";

export type TrackedJob = ExportJob & {
  follow: Follow;
  /** El archivo (o el trabajo) ya no está: venció o se borró. */
  unavailable: boolean;
  /** Esta página la pidió o la vio en curso: sus cambios se anuncian. */
  followed: boolean;
};

export type TrackerState = {
  /** La lista del libro: hasta tenerla no se sabe qué hay pedido. */
  history: "loading" | "ready" | ApiError;
  /** La más reciente primero. */
  jobs: readonly TrackedJob[];
  requesting: boolean;
  /** El último fallo al consultar. No dice nada de la exportación: se sigue intentando (salvo sin sesión). */
  checkError: ApiError | null;
  /** Las que terminaron mientras se seguían y todavía no se avisaron. */
  notices: readonly string[];
};

export const isActive = (job: TrackedJob) => !job.unavailable && (job.status === "pending" || job.status === "processing");

export const latestOf = (jobs: readonly TrackedJob[], format: ExportFormat) => jobs.find((j) => j.format === format);

/** Si la última de un formato falló, la anterior que todavía se puede descargar. */
export function previousOf(jobs: readonly TrackedJob[], format: ExportFormat): TrackedJob | undefined {
  const [latest, ...older] = jobs.filter((j) => j.format === format);
  return latest?.status === "failed" ? older.find((j) => j.downloadable) : undefined;
}

const sameOptions = (a: ExportOptions, b: ExportOptions) =>
  a.format === b.format && a.locale === b.locale && a.includeAuthor === b.includeAuthor;

const systemClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

export type TrackerDeps = { api: ExportsApi; clock?: Clock };

export type RequestResult = { ok: true } | { ok: false; error: ApiError };

export type ExportTracker = ReturnType<typeof createExportTracker>;

export function createExportTracker(deps: TrackerDeps, projectId: string) {
  const { api } = deps;
  const clock = deps.clock ?? systemClock;

  let state: TrackerState = { history: "loading", jobs: [], requesting: false, checkError: null, notices: [] };
  const listeners = new Set<() => void>();
  function update(patch: Partial<TrackerState>) {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  }

  let running = false;
  let visible = true;
  /** Sin sesión no se consulta más hasta que la persona lo pida. */
  let halted = false;
  /** Cambia al parar: las respuestas pedidas antes ya no cuentan. */
  let generation = 0;
  let recovering: Promise<void> | null = null;
  /** Un pedido del que no se sabe si llegó, y lo que había antes de hacerlo. */
  let unconfirmed: { options: ExportOptions; known: Set<string> } | null = null;
  const timers = new Map<string, unknown>();
  const checking = new Set<string>();
  /** Desde cuándo sigue esta página cada una: el reloj del equipo puede no coincidir con el del servidor. */
  const since = new Map<string, number>();

  const find = (id: string) => state.jobs.find((j) => j.id === id);

  function clearTimer(id: string) {
    if (timers.has(id)) clock.clear(timers.get(id));
    timers.delete(id);
  }
  const clearTimers = () => [...timers.keys()].forEach(clearTimer);

  function track(server: ExportJob, requested = false): TrackedJob {
    const before = find(server.id);
    const job: TrackedJob = {
      ...server,
      follow: before?.follow ?? "normal",
      unavailable: before?.unavailable || (server.status === "done" && !server.downloadable),
      followed: requested || Boolean(before?.followed) || server.status === "pending" || server.status === "processing",
    };
    if (job.unavailable) job.downloadable = false;
    if (isActive(job) && !since.has(job.id)) since.set(job.id, clock.now());
    return job;
  }

  /** Los avisos, con el de esta si acaba de terminar. */
  function noticesWith(before: TrackedJob | undefined, job: TrackedJob, requested = false, notices = state.notices): readonly string[] {
    const finished = !isActive(job) && (before ? isActive(before) : requested);
    return finished && !notices.includes(job.id) ? [...notices, job.id] : notices;
  }

  /** Pone la que llegó del servidor en su sitio. */
  function adopt(server: ExportJob, requested = false) {
    const before = find(server.id);
    if (requested) since.set(server.id, clock.now());
    const job = track(server, requested);
    if (requested) job.follow = "normal";
    const jobs = before ? state.jobs.map((j) => (j.id === job.id ? job : j)) : [job, ...state.jobs];
    update({
      jobs: [...jobs].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      notices: noticesWith(before, job, requested),
    });
    schedule(job.id);
  }

  function markUnavailable(id: string) {
    const before = find(id);
    if (!before) return;
    clearTimer(id);
    const job = { ...before, unavailable: true, downloadable: false };
    update({ jobs: state.jobs.map((j) => (j.id === id ? job : j)), notices: noticesWith(before, job) });
  }

  function schedule(id: string, retryAfterSeconds = 0) {
    clearTimer(id);
    const job = find(id);
    if (!running || !job || !isActive(job)) return;
    const elapsed = clock.now() - (since.get(id) ?? clock.now());
    const follow: Follow = elapsed >= GIVE_UP_AFTER ? "stopped" : elapsed >= SLOW_AFTER ? "slow" : "normal";
    if (follow !== job.follow) update({ jobs: state.jobs.map((j) => (j.id === id ? { ...j, follow } : j)) });
    if (follow === "stopped" || !visible || halted) return;
    const delay = Math.max(follow === "slow" ? SLOW_DELAY : FAST_DELAY, retryAfterSeconds * 1000);
    timers.set(id, clock.set(() => {
      timers.delete(id);
      void check(id);
    }, delay));
  }

  const scheduleAll = () => state.jobs.filter(isActive).forEach((j) => schedule(j.id));

  async function check(id: string): Promise<void> {
    if (checking.has(id)) return;
    clearTimer(id);
    checking.add(id);
    const asked = generation;
    const result = await api.get(id);
    checking.delete(id);
    // Se paró mientras llegaba (y quizá ya se volvió a arrancar): quien arranque pide la lista.
    if (asked !== generation) return;
    if (result.ok) {
      halted = false;
      update({ checkError: null });
      return adopt(result.data);
    }
    if (result.error.status === 404) return markUnavailable(id);
    update({ checkError: result.error });
    if (result.error.status === 401) {
      halted = true;
      return clearTimers();
    }
    schedule(id, result.error.retryAfterSeconds);
  }

  async function load(): Promise<void> {
    const asked = generation;
    if (state.history !== "ready") update({ history: "loading" });
    const result = await api.list(projectId);
    if (asked !== generation) return;
    if (!result.ok) {
      // Con una lista anterior se sigue con ella; sin ninguna, no se sabe qué hay.
      update(state.history === "ready" ? { checkError: result.error } : { history: result.error });
      return scheduleAll();
    }
    halted = false;
    let notices = state.notices;
    const jobs = result.data.exports.map((server) => {
      const before = find(server.id);
      const job = track(server);
      notices = noticesWith(before, job, false, notices);
      return job;
    });
    update({ history: "ready", jobs, notices, checkError: null });
    scheduleAll();
  }

  /** Pide la lista del libro. Si ya se está pidiendo, es la misma. */
  function recover(): Promise<void> {
    recovering ??= load().finally(() => {
      recovering = null;
    });
    return recovering;
  }

  /**
   * Busca en la lista la que se pidió sin saber si llegó. "missing": no está. Con `retrying` (se vuelve a pedir, quizá
   * con texto nuevo), solo vale la que sigue en curso: la que ya terminó queda en la lista y se pide otra.
   */
  async function findUnconfirmed(retrying = false): Promise<"found" | "missing" | ApiError> {
    const attempt = unconfirmed!;
    const result = await api.list(projectId);
    if (!result.ok) return result.error;
    const created = result.data.exports.find((j) => !attempt.known.has(j.id) && sameOptions(j, attempt.options));
    if (!created) return "missing";
    unconfirmed = null;
    const follow = !retrying || created.status === "pending" || created.status === "processing";
    adopt(created, follow);
    return follow ? "found" : "missing";
  }

  async function create(options: ExportOptions): Promise<RequestResult> {
    // Sin la lista no se sabría después cuál es la nueva.
    if (state.history !== "ready") await recover();
    else if (recovering) await recovering;
    if (state.history !== "ready") {
      return { ok: false, error: state.history === "loading" ? { status: 0, code: "network" } : state.history };
    }
    const current = latestOf(state.jobs, options.format);
    // La misma, ya en camino: no se pide otra. Si se dejó de consultar, pedirla la vuelve a seguir.
    if (current && isActive(current) && sameOptions(current, options) && current.follow !== "stopped") return { ok: true };

    if (unconfirmed && sameOptions(unconfirmed.options, options)) {
      const found = await findUnconfirmed(true);
      if (found === "found") return { ok: true };
      if (found !== "missing") return { ok: false, error: found };
    }
    const known = unconfirmed && sameOptions(unconfirmed.options, options) ? unconfirmed.known : new Set(state.jobs.map((j) => j.id));
    const result = await api.create(projectId, options);
    if (result.ok) {
      unconfirmed = null;
      halted = false;
      adopt(result.data, true);
      return { ok: true };
    }
    if (!outcomeUnknown(result.error)) return { ok: false, error: result.error };
    unconfirmed = { options, known };
    return (await findUnconfirmed()) === "found" ? { ok: true } : { ok: false, error: result.error };
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    /** Al mostrar la página (la primera vez o al volver a ella). */
    start() {
      running = true;
      void recover();
    },
    /** Al salir de la página: no se consulta más. */
    stop() {
      running = false;
      generation++;
      recovering = null;
      checking.clear();
      clearTimers();
    },

    /** Con la pestaña oculta no se consulta; al volver, se comprueba enseguida. */
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      if (!visible) return clearTimers();
      if (!running) return;
      halted = false;
      for (const job of state.jobs.filter(isActive)) void check(job.id);
    },

    recover,

    async request(options: ExportOptions): Promise<RequestResult> {
      if (state.requesting) return { ok: true };
      update({ requesting: true });
      try {
        return await create(options);
      } finally {
        update({ requesting: false });
      }
    },

    /** «Comprobar ahora». */
    checkNow(id: string) {
      halted = false;
      return check(id);
    },

    async download(id: string): Promise<ApiResult<Download>> {
      const result = await api.download(id);
      if (!result.ok) {
        const { status, code } = result.error;
        // 410: venció. 404: el mantenimiento ya la borró.
        if (status === 410 || status === 404) markUnavailable(id);
        else if (code === "export_not_ready" || code === "export_failed") void check(id);
      }
      return result;
    },

    dismissNotice(id: string) {
      if (state.notices.includes(id)) update({ notices: state.notices.filter((n) => n !== id) });
    },
  };
}
