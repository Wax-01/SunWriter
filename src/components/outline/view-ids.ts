// Las vistas que existen. Para añadir una: su id aquí, su componente en `views.tsx` (en un archivo propio) y su
// nombre en `outline.views` de los diccionarios.
export const OUTLINE_VIEWS = ["list"] as const;
export type OutlineViewId = (typeof OUTLINE_VIEWS)[number];

/** La vista pedida en `?view=`; si no existe, la primera. */
export const resolveView = (value: string | null | undefined): OutlineViewId =>
  OUTLINE_VIEWS.find((id) => id === value) ?? OUTLINE_VIEWS[0];
