// Cómo dejó la persona el panel de la estructura de cada libro: capítulos contraídos y descripciones a la vista.
// Es una preferencia de este navegador (localStorage), no de la cuenta.

export type PanelView = {
  /** Capítulos que ocultan sus escenas. Uno nuevo no está: nace expandido. */
  collapsed: string[];
  /** El ojo: con él abierto se ven las descripciones. */
  descriptions: boolean;
  /** La última escena abierta: volver a ella (recargar) no expande un capítulo que se contrajo. */
  scene: string | null;
};

export const NEW_PANEL_VIEW: PanelView = { collapsed: [], descriptions: false, scene: null };

export const panelViewKey = (projectId: string) => `sunwriter:panel:${projectId}`;

/** Lo guardado puede faltar o estar mal escrito: entonces, como la primera vez. */
export function parsePanelView(raw: string | null): PanelView {
  try {
    const value = JSON.parse(raw ?? "null") as Partial<PanelView> | null;
    return {
      collapsed: Array.isArray(value?.collapsed) ? value.collapsed.filter((id) => typeof id === "string") : [],
      descriptions: value?.descriptions === true,
      scene: typeof value?.scene === "string" ? value.scene : null,
    };
  } catch {
    return NEW_PANEL_VIEW;
  }
}

/** Devuelve el mismo objeto si ya estaba expandido. */
export function expand(view: PanelView, chapterId: string): PanelView {
  if (!view.collapsed.includes(chapterId)) return view;
  return { ...view, collapsed: view.collapsed.filter((id) => id !== chapterId) };
}

export const toggle = (view: PanelView, chapterId: string): PanelView =>
  view.collapsed.includes(chapterId) ? expand(view, chapterId) : { ...view, collapsed: [...view.collapsed, chapterId] };

/**
 * Se abrió una escena: si es otra que la última, o se llegó a ella desde fuera del editor de este libro, su capítulo
 * se expande. Sin lo segundo (recargar) la misma escena lo deja como estaba.
 */
export function opened(view: PanelView, chapterId: string, sceneId: string, fromOutside = false): PanelView {
  return !fromOutside && view.scene === sceneId ? view : { ...expand(view, chapterId), scene: sceneId };
}

/** Marca de un solo uso en la dirección: el editor la quita al atenderla, así que recargar ya no la lleva. */
export const REVEAL_PARAM = "reveal";

/** El enlace a una escena desde fuera del editor de su libro. */
export const outsideSceneHref = (lang: string, projectId: string, sceneId: string) =>
  `/${lang}/projects/${projectId}?scene=${sceneId}&${REVEAL_PARAM}=1`;
