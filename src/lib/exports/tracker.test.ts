import { describe, expect, it, vi } from "vitest";
import type { ApiError } from "@/i18n/auth-errors";
import type { ApiResult, Download } from "../api/client";
import type { ExportJob, ExportOptions, ExportsApi } from "./client";
import {
  createExportTracker, FAST_DELAY, GIVE_UP_AFTER, latestOf, previousOf, SLOW_AFTER, SLOW_DELAY,
} from "./tracker";

const ok = <T>(data: T): ApiResult<T> => ({ ok: true, data });
const fail = <T>(status: number, code: string): ApiResult<T> => ({ ok: false, error: { status, code } as ApiError });
const offline = <T>() => fail<T>(0, "network");

const docx: ExportOptions = { format: "docx", locale: "es", includeAuthor: false };
const pdf: ExportOptions = { ...docx, format: "pdf" };

const job = (id: string, patch: Partial<ExportJob> = {}): ExportJob => ({
  id, projectId: "p", ...docx, status: "pending", createdAt: `2026-12-24T10:00:0${id.at(-1)}.000Z`,
  finishedAt: null, expiresAt: null, error: null, downloadable: false, ...patch,
});
const done = (id: string, patch: Partial<ExportJob> = {}) => job(id, { status: "done", downloadable: true, ...patch });
const failed = (id: string, patch: Partial<ExportJob> = {}) => job(id, { status: "failed", error: { code: "interrupted" }, ...patch });

/** Reloj de mentira: `advance` ejecuta en orden lo que venza y deja resolver las promesas. */
function fakeClock() {
  let now = 0;
  let next = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  return {
    now: () => now,
    set(fn: () => void, ms: number) {
      pending.set(next, { at: now + ms, fn });
      return next++;
    },
    clear: (handle: unknown) => void pending.delete(handle as number),
    settle,
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        await settle();
        const due = [...pending].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        pending.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
      await settle();
    },
  };
}

/** Un servidor de mentira: `jobs` es lo que hay; `down` corta la red. */
function setup(initial: ExportJob[] = []) {
  const clock = fakeClock();
  const server = { jobs: [...initial], down: false };
  const api = {
    list: vi.fn(async () => (server.down ? offline<{ exports: ExportJob[] }>() : ok({ exports: [...server.jobs] }))),
    get: vi.fn(async (id: string) => {
      if (server.down) return offline<ExportJob>();
      const found = server.jobs.find((j) => j.id === id);
      return found ? ok(found) : fail<ExportJob>(404, "not_found");
    }),
    create: vi.fn(async (_projectId: string, options: ExportOptions) => {
      if (server.down) return offline<ExportJob>();
      const created = job(`j${server.jobs.length + 1}`, options);
      server.jobs.unshift(created);
      return ok(created);
    }),
    download: vi.fn(async (): Promise<ApiResult<Download>> => ok({ blob: new Blob(), fileName: "a.docx" })),
  };
  const tracker = createExportTracker({ api: api satisfies ExportsApi, clock }, "p");
  const start = async () => {
    tracker.start();
    await clock.settle();
  };
  /** El servidor cambia el trabajo `id`. */
  const serverSets = (id: string, patch: Partial<ExportJob>) => {
    server.jobs = server.jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  };
  const state = () => tracker.getState();
  const latest = (format: "docx" | "pdf" = "docx") => latestOf(state().jobs, format);
  return { clock, server, api, tracker, start, serverSets, state, latest };
}

describe("seguimiento", () => {
  it("consulta cada 3 s hasta que está lista, avisa una vez y para", async () => {
    const t = setup();
    await t.start();
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    await t.clock.advance(FAST_DELAY);
    t.serverSets("j1", { status: "processing" });
    await t.clock.advance(FAST_DELAY);
    expect(t.latest()?.status).toBe("processing");
    t.serverSets("j1", { status: "done", downloadable: true });
    await t.clock.advance(FAST_DELAY);
    expect(t.latest()).toMatchObject({ status: "done", downloadable: true, followed: true });
    expect(t.state().notices).toEqual(["j1"]);
    await t.clock.advance(SLOW_DELAY * 4);
    expect(t.api.get).toHaveBeenCalledTimes(3);
    t.tracker.dismissNotice("j1");
    expect(t.state().notices).toEqual([]);
  });

  it("si falla, avisa", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    t.serverSets("j1", { status: "failed", error: { code: "file_too_large" } });
    await t.clock.advance(FAST_DELAY);
    expect(t.latest()?.error).toEqual({ code: "file_too_large" });
    expect(t.state().notices).toEqual(["j1"]);
  });

  it("a los 2 minutos consulta cada 15 s y a los 30 se detiene; «Comprobar ahora» consulta una vez", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    await t.clock.advance(SLOW_AFTER - FAST_DELAY);
    expect(t.latest()?.follow).toBe("normal");
    await t.clock.advance(FAST_DELAY);
    expect(t.latest()?.follow).toBe("slow");
    t.api.get.mockClear();
    await t.clock.advance(SLOW_DELAY * 4);
    expect(t.api.get).toHaveBeenCalledTimes(4);

    await t.clock.advance(GIVE_UP_AFTER);
    expect(t.latest()?.follow).toBe("stopped");
    t.api.get.mockClear();
    await t.clock.advance(GIVE_UP_AFTER);
    expect(t.api.get).not.toHaveBeenCalled();

    await t.tracker.checkNow("j1");
    await t.clock.advance(GIVE_UP_AFTER);
    expect(t.api.get).toHaveBeenCalledTimes(1);
    expect(t.latest()?.follow).toBe("stopped");

    t.serverSets("j1", { status: "done", downloadable: true });
    await t.tracker.checkNow("j1");
    expect(t.latest()?.status).toBe("done");
  });

  it("pedirla otra vez cuando se dejó de consultar la vuelve a seguir", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    await t.clock.advance(GIVE_UP_AFTER + SLOW_DELAY);
    t.api.create.mockResolvedValueOnce(ok(job("j1")));
    await t.tracker.request(docx);
    expect(t.latest()?.follow).toBe("normal");
    t.api.get.mockClear();
    await t.clock.advance(FAST_DELAY);
    expect(t.api.get).toHaveBeenCalledTimes(1);
  });

  it("con la pestaña oculta no consulta; al volver comprueba enseguida", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    t.tracker.setVisible(false);
    await t.clock.advance(SLOW_AFTER);
    expect(t.api.get).not.toHaveBeenCalled();
    t.tracker.setVisible(true);
    await t.clock.settle();
    expect(t.api.get).toHaveBeenCalledTimes(1);
    expect(t.latest()?.follow).toBe("slow");
  });

  it("sin red sigue intentando y no la da por fallida", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    t.server.down = true;
    await t.clock.advance(FAST_DELAY);
    expect(t.state().checkError?.code).toBe("network");
    expect(t.latest()?.status).toBe("pending");
    expect(t.state().notices).toEqual([]);
    t.server.down = false;
    await t.clock.advance(FAST_DELAY);
    expect(t.state().checkError).toBeNull();
  });

  it("sin sesión deja de consultar hasta que se pide", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    t.api.get.mockResolvedValueOnce(fail(401, "unauthenticated"));
    await t.clock.advance(FAST_DELAY);
    await t.clock.advance(SLOW_AFTER);
    expect(t.api.get).toHaveBeenCalledTimes(1);
    expect(t.state().checkError?.status).toBe(401);
    await t.tracker.checkNow("j1");
    await t.clock.advance(SLOW_DELAY);
    expect(t.api.get.mock.calls.length).toBeGreaterThan(2);
  });

  it("un 404 al consultar: ya no existe, se avisa y se deja de consultar", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    t.server.jobs = [];
    await t.clock.advance(SLOW_AFTER);
    expect(t.latest()?.unavailable).toBe(true);
    expect(t.state().notices).toEqual(["j1"]);
    expect(t.api.get).toHaveBeenCalledTimes(1);
  });

  it("parado no consulta, y la respuesta que venía en camino no cuenta", async () => {
    const t = setup([job("j1")]);
    await t.start();
    let answer!: (result: ApiResult<ExportJob>) => void;
    t.api.get.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await t.clock.advance(FAST_DELAY);
    t.tracker.stop();
    answer(ok(done("j1")));
    await t.clock.advance(SLOW_AFTER);
    expect(t.latest()?.status).toBe("pending");
    expect(t.api.get).toHaveBeenCalledTimes(1);
  });
});

describe("recuperación", () => {
  it("muestra la última de cada formato y no avisa de las que ya habían terminado", async () => {
    const t = setup([done("j3", pdf), done("j2"), done("j1", pdf)]);
    await t.start();
    expect(t.latest("docx")?.id).toBe("j2");
    expect(t.latest("pdf")?.id).toBe("j3");
    expect(t.state().notices).toEqual([]);
    expect(t.latest("docx")?.followed).toBe(false);
    await t.clock.advance(SLOW_AFTER);
    expect(t.api.get).not.toHaveBeenCalled();
  });

  it("sigue la que está en curso y avisa al terminar", async () => {
    const t = setup([job("j1")]);
    await t.start();
    t.serverSets("j1", { status: "done", downloadable: true });
    await t.clock.advance(FAST_DELAY);
    expect(t.state().notices).toEqual(["j1"]);
  });

  it("al volver a la página avisa de la que terminó mientras tanto", async () => {
    const t = setup([job("j1")]);
    await t.start();
    t.tracker.stop();
    t.serverSets("j1", { status: "done", downloadable: true });
    await t.start();
    expect(t.state().notices).toEqual(["j1"]);
  });

  it("si la última falló, ofrece la anterior que se puede descargar", async () => {
    const t = setup([failed("j3"), done("j2"), done("j1")]);
    await t.start();
    expect(previousOf(t.state().jobs, "docx")?.id).toBe("j2");
    expect(previousOf(t.state().jobs, "pdf")).toBeUndefined();
  });

  it("con la última lista no se muestra la anterior", async () => {
    const t = setup([done("j2"), done("j1")]);
    await t.start();
    expect(previousOf(t.state().jobs, "docx")).toBeUndefined();
  });

  it("una vencida se marca como no disponible", async () => {
    const t = setup([done("j1", { downloadable: false })]);
    await t.start();
    expect(t.latest()?.unavailable).toBe(true);
  });

  it("si la lista falla lo dice, y sin lista no pide nada", async () => {
    const t = setup();
    t.server.down = true;
    await t.start();
    expect(t.state().history).toMatchObject({ code: "network" });
    expect(await t.tracker.request(docx)).toMatchObject({ ok: false, error: { code: "network" } });
    expect(t.api.create).not.toHaveBeenCalled();
    t.server.down = false;
    await t.tracker.recover();
    expect(t.state().history).toBe("ready");
  });
});

describe("pedir", () => {
  it("con la misma ya en curso no pide otra; con otras opciones sí, y pasa a ser la última", async () => {
    const t = setup();
    await t.start();
    await t.tracker.request(docx);
    await t.tracker.request(docx);
    expect(t.api.create).toHaveBeenCalledTimes(1);
    await t.tracker.request({ ...docx, locale: "en" });
    expect(t.api.create).toHaveBeenCalledTimes(2);
    expect(t.latest()?.id).toBe("j2");
  });

  it("un 429 llega con su espera y no se mira la lista", async () => {
    const t = setup();
    await t.start();
    t.api.create.mockResolvedValueOnce({ ok: false, error: { status: 429, code: "rate_limited", retryAfterSeconds: 60 } });
    expect(await t.tracker.request(docx)).toMatchObject({ error: { retryAfterSeconds: 60 } });
    expect(t.api.list).toHaveBeenCalledTimes(1);
    expect(t.state().requesting).toBe(false);
  });

  it("si la red se corta pero el servidor la creó, sigue esa", async () => {
    const t = setup();
    await t.start();
    t.api.create.mockImplementationOnce(async () => {
      t.server.jobs.unshift(job("j1"));
      return offline();
    });
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    expect(t.latest()?.id).toBe("j1");
    await t.clock.advance(FAST_DELAY);
    expect(t.api.get).toHaveBeenCalledWith("j1");
  });

  it("sin red al pedir ni al mirar, mira la lista antes de repetir", async () => {
    const t = setup([done("j1")]);
    await t.start();
    t.server.down = true;
    expect(await t.tracker.request(docx)).toMatchObject({ ok: false, error: { code: "network" } });
    expect(await t.tracker.request(docx)).toMatchObject({ ok: false });
    expect(t.api.create).toHaveBeenCalledTimes(1);
    // El primer pedido había llegado, y sigue en curso.
    t.server.down = false;
    t.server.jobs.unshift(job("j2"));
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    expect(t.api.create).toHaveBeenCalledTimes(1);
    expect(t.latest()?.id).toBe("j2");
  });

  it("al reintentar, si la que llegó ya terminó, queda en la lista y se pide otra con el texto de ahora", async () => {
    const t = setup();
    await t.start();
    t.server.down = true;
    await t.tracker.request(docx);
    t.server.down = false;
    t.server.jobs.unshift(done("j1"));
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    expect(t.api.create).toHaveBeenCalledTimes(2);
    expect(t.latest()?.id).toBe("j2");
    expect(t.state().jobs.find((j) => j.id === "j1")?.downloadable).toBe(true);
    expect(t.state().notices).toEqual([]);
  });

  it("si la respuesta se pierde y la creada ya terminó, el mismo pedido la sigue", async () => {
    const t = setup();
    await t.start();
    t.api.create.mockImplementationOnce(async () => {
      t.server.jobs.unshift(done("j1"));
      return offline();
    });
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    expect(t.api.create).toHaveBeenCalledTimes(1);
    expect(t.state().notices).toEqual(["j1"]);
  });

  it("si la lista no la tiene, la vuelve a pedir", async () => {
    const t = setup();
    await t.start();
    t.api.create.mockResolvedValueOnce(fail(500, "internal"));
    expect(await t.tracker.request(docx)).toMatchObject({ ok: false, error: { code: "internal" } });
    expect(await t.tracker.request(docx)).toEqual({ ok: true });
    expect(t.api.create).toHaveBeenCalledTimes(2);
  });
});

describe("descarga", () => {
  it.each([
    [410, "export_expired"],
    [404, "not_found"],
  ])("un %i la marca como no disponible, sin aviso", async (status, code) => {
    const t = setup([done("j1")]);
    await t.start();
    t.api.download.mockResolvedValueOnce(fail(status, code));
    expect(await t.tracker.download("j1")).toMatchObject({ ok: false });
    expect(t.latest()).toMatchObject({ unavailable: true, downloadable: false });
    expect(t.state().notices).toEqual([]);
  });

  it("un fallo de red la deja como estaba", async () => {
    const t = setup([done("j1")]);
    await t.start();
    t.api.download.mockResolvedValueOnce(offline());
    await t.tracker.download("j1");
    expect(t.latest()?.downloadable).toBe(true);
  });
});
