// Qué menciones se resaltan (ADR 0016). `all` es la preferencia de la cuenta y funciona como «seleccionar todo»; la
// selección por ficha dura mientras el editor está abierto.

export type Highlight = {
  all: boolean;
  /** Fichas activadas una por una, en minúsculas. Vacío con `all`. */
  ids: ReadonlySet<string>;
};

export const createHighlight = (all: boolean): Highlight => ({ all, ids: new Set() });

export const isHighlighted = ({ all, ids }: Highlight, id: string): boolean => all || ids.has(id.toLowerCase());

/** Con `all`, apagar una apaga `all` y deja activadas las demás de `listed`. */
export function toggleEntityHighlight(highlight: Highlight, id: string, listed: readonly string[]): Highlight {
  const key = id.toLowerCase();
  const ids = new Set(highlight.all ? listed.map((other) => other.toLowerCase()) : highlight.ids);
  if (isHighlighted(highlight, key)) ids.delete(key);
  else ids.add(key);
  return { all: false, ids };
}

/** Encenderlo las activa todas; apagarlo las apaga todas. */
export const toggleAllHighlight = ({ all }: Highlight): Highlight => createHighlight(!all);
