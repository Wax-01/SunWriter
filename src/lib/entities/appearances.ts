// «¿En qué escenas aparece?» sin React: abrir, cerrar, pedir una sola vez y reintentar (ADR 0016). Las peticiones gastan
// del mismo límite que la búsqueda.
import type { ApiError } from "@/i18n/auth-errors";
import type { Appearances, EntityEditApi } from "./client";

export type AppearancesResult =
  | { phase: "loading" }
  | { phase: "ready"; books: Appearances["books"] }
  | { phase: "error"; error: ApiError };

export type AppearancesView = {
  open: boolean;
  /** `idle`: todavía no se han pedido. */
  result: AppearancesResult | { phase: "idle" };
};

export type AppearancesStore = ReturnType<typeof createAppearances>;

type Book = Appearances["books"][number];
export type Place = Book["scenes"][number];

/**
 * Lo que se lista de un libro: sus escenas, o, si se escribe sin ellas, una entrada por capítulo que lleva a la
 * primera parte donde aparece y junta cómo se encontró.
 */
export function placesOf(book: Book): Place[] {
  if (!book.withoutScenes) return book.scenes;
  const chapters = new Map<string, Place>();
  for (const scene of book.scenes) {
    const known = chapters.get(scene.chapter.id);
    if (!known) chapters.set(scene.chapter.id, scene);
    else {
      const found = new Set([...known.foundBy, ...scene.foundBy]);
      chapters.set(scene.chapter.id, { ...known, foundBy: (["mention", "text"] as const).filter((f) => found.has(f)) });
    }
  }
  return [...chapters.values()];
}

/** En cuántos sitios aparece, y en qué se cuenta: `places` si hay libros de los dos modos. */
export function appearanceCount(books: readonly Book[]) {
  const unit = books.every((b) => !b.withoutScenes) ? "scenes" as const
    : books.every((b) => b.withoutScenes) ? "chapters" as const
    : "places" as const;
  return { n: books.reduce((n, book) => n + placesOf(book).length, 0), unit };
}

export function createAppearances(api: Pick<EntityEditApi, "appearances">, entityId: string) {
  let view: AppearancesView = { open: false, result: { phase: "idle" } };
  let asked = 0;
  const listeners = new Set<() => void>();

  function update(patch: Partial<AppearancesView>) {
    view = { ...view, ...patch };
    for (const listener of listeners) listener();
  }

  async function request() {
    const turn = ++asked;
    const result = await api.appearances(entityId);
    if (turn !== asked) return;
    update({
      result: result.ok ? { phase: "ready", books: result.data.books } : { phase: "error", error: result.error },
    });
  }

  /** Vuelve a pedirlas; las que ya se ven se quedan mientras llegan. */
  function load() {
    if (view.result.phase !== "ready") update({ result: { phase: "loading" } });
    return request();
  }

  return {
    getState: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    load,
    /** Solo se piden la primera vez: al reabrir se ve lo que ya había, aunque fuera un error. */
    toggle() {
      const open = !view.open;
      update({ open });
      if (open && view.result.phase === "idle") void load();
    },
    retry() {
      update({ result: { phase: "loading" } });
      return request();
    },
  };
}
