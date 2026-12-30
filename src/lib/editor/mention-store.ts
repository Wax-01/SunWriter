// Las fichas que se pueden mencionar en el libro abierto. Vive fuera de React para que las menciones del editor
// (que no son componentes) y el resto de la pantalla lean lo mismo.
import type { ApiError } from "@/i18n/auth-errors";
import type { EntitiesApi, Entity, Group } from "@/lib/entities/client";
import { outcomeUnknown } from "../api/client";
import { createHighlight, isHighlighted, toggleAllHighlight, toggleEntityHighlight, type Highlight } from "./mention-highlight";

export type MentionState = {
  /** `ready` cuando alguna vez se cargó bien la lista: solo entonces se puede saber qué falta. */
  status: "loading" | "ready" | "error";
  entities: readonly Entity[];
  /** Los grupos del libro (o de su saga), en orden. */
  groups: readonly Group[];
  /** Ids (en minúsculas) que el servidor no aceptó al guardar, o que ya no existen. */
  ignored: ReadonlySet<string>;
  creating: boolean;
  /** Qué menciones se resaltan. Va aquí para que el mismo aviso llegue a todas. */
  highlight: Highlight;
};

export type CreateResult =
  | { ok: true; entity: Entity }
  | { ok: false; error: ApiError }
  /** Antes no se supo si la ficha se creó: se recargó la lista y hay que mirarla antes de repetir. */
  | { ok: false; checkFirst: true };

export type MentionStore = ReturnType<typeof createMentionStore>;

export function createMentionStore(api: EntitiesApi, projectId: string, highlightAll = false) {
  let state: MentionState = {
    status: "loading", entities: [], groups: [], ignored: new Set(), creating: false, highlight: createHighlight(highlightAll),
  };
  let byId = new Map<string, Entity>();
  let names = new Map<string, string>();
  let asked = 0;
  /** Cuántas veces se ha cambiado una ficha suelta: una lista pedida antes ya no sirve. */
  let touched = 0;
  let latest: Promise<boolean> = Promise.resolve(true);
  let failure: ApiError | null = null;
  let unsure = false;
  const listeners = new Set<() => void>();

  function update(patch: Partial<MentionState>) {
    state = { ...state, ...patch };
    if (patch.entities) {
      byId = new Map(patch.entities.map((e) => [e.id.toLowerCase(), e]));
      names = new Map(patch.entities.map((e) => [e.id.toLowerCase(), e.name]));
    }
    for (const listener of listeners) listener();
  }

  /** false: no se pudo cargar. Lo que ya había se conserva. */
  function reload(): Promise<boolean> {
    latest = load(++asked);
    return latest;
  }

  async function load(turn: number): Promise<boolean> {
    let before: number;
    let result: Awaited<ReturnType<EntitiesApi["list"]>>;
    let groups: Awaited<ReturnType<EntitiesApi["listGroups"]>>;
    // Si mientras llegaba se creó, se leyó o se borró una ficha, la respuesta la desharía: se vuelve a pedir.
    do {
      before = touched;
      [result, groups] = await Promise.all([api.list(projectId), api.listGroups(projectId)]);
      if (turn !== asked) return latest; // hay una petición posterior: se espera a la suya, que es la que se aplica
    } while (result.ok && before !== touched);
    const failed = !result.ok ? result : !groups.ok ? groups : null;
    if (failed || !result.ok || !groups.ok) {
      failure = failed!.error;
      if (state.status !== "ready") update({ status: "error" });
      return false;
    }
    const entities = result.data.entities;
    const present = new Set(entities.map((e) => e.id.toLowerCase()));
    update({ status: "ready", entities, groups: groups.data.groups, ignored: new Set([...state.ignored].filter((id) => !present.has(id))) });
    return true;
  }

  /** Una ficha recién creada o leída: se añade o se actualiza sin pedir la lista. */
  function remember(entity: Entity) {
    touched++;
    const id = entity.id.toLowerCase();
    const known = byId.get(id);
    const ignored = new Set(state.ignored);
    ignored.delete(id);
    update({ entities: known ? state.entities.map((e) => (e === known ? entity : e)) : [...state.entities, entity], ignored });
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    reload,
    remember,
    names: (): ReadonlyMap<string, string> => names,
    /** Por qué falló la última carga que falló. */
    lastError: (): ApiError | null => failure,

    /** Cómo se ve una mención: el nombre actual si se conoce (si no, el guardado), si falta su ficha y si se resalta. */
    lookup(id: string, savedLabel: string): { name: string; missing: boolean; highlighted: boolean } {
      const key = id.toLowerCase();
      return {
        name: names.get(key) ?? savedLabel,
        missing: state.ignored.has(key) || (state.status === "ready" && !byId.has(key)),
        highlighted: isHighlighted(state.highlight, key),
      };
    },

    toggleHighlight(id: string) {
      update({ highlight: toggleEntityHighlight(state.highlight, id, state.entities.map((e) => e.id)) });
    },

    toggleHighlightAll() {
      update({ highlight: toggleAllHighlight(state.highlight) });
    },

    /** Al salir del editor se olvida la selección por ficha; «todas» se queda. */
    resetHighlightSelection() {
      if (state.highlight.ids.size) update({ highlight: createHighlight(state.highlight.all) });
    },

    addIgnored(ids: readonly string[]) {
      const added = ids.map((id) => id.toLowerCase()).filter((id) => !state.ignored.has(id));
      if (added.length) update({ ignored: new Set([...state.ignored, ...added]) });
    },

    /** La ficha ya no existe. */
    forget(id: string) {
      touched++;
      const key = id.toLowerCase();
      update({ entities: state.entities.filter((e) => e.id.toLowerCase() !== key), ignored: new Set([...state.ignored, key]) });
    },

    /** Crea en el libro. null si ya hay una creación en marcha. */
    async create(groupId: string, name: string): Promise<CreateResult | null> {
      if (state.creating) return null;
      update({ creating: true });
      try {
        if (unsure) {
          if (!(await reload())) return { ok: false, error: { status: 0, code: "network" } };
          unsure = false;
          return { ok: false, checkFirst: true };
        }
        const result = await api.create(projectId, groupId, name);
        if (result.ok) {
          remember(result.data);
          return { ok: true, entity: result.data };
        }
        if (outcomeUnknown(result.error)) {
          // Pudo llegar: se recarga la lista antes de dejar repetir, para no duplicar la ficha.
          unsure = !(await reload());
        }
        return { ok: false, error: result.error };
      } finally {
        update({ creating: false });
      }
    },
  };
}
