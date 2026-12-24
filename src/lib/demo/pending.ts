// El texto que una demo vencida dejó sin guardar. La cuenta ya no existe, así que solo queda en las copias locales
// (ADR 0015). Para encontrarlas se recuerda en `localStorage` el id de la cuenta de demo, que no es secreto; así no
// se miran ni se tocan las copias de otras cuentas.
import type { DocNode } from "../../server/manuscript/content";
import { docToText } from "../../server/manuscript/content";
import { TIMED_OUT, within, type DraftStore } from "../editor/drafts";

export const DEMO_USER_KEY = "sw_demo_user";

/** `localStorage` puede no estar (modo privado, permisos): entonces no se recuerda nada. */
type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function storedDemo(storage: () => Store): string | null {
  try {
    return storage().getItem(DEMO_USER_KEY);
  } catch {
    return null;
  }
}

export function rememberDemo(storage: () => Store, userId: string): void {
  try {
    storage().setItem(DEMO_USER_KEY, userId);
  } catch {
    // sin almacenamiento
  }
}

/**
 * Recuerda la demo actual, salvo que la recordada sea otra que aún tiene texto sin borrar (o no se sabe): si se
 * perdiera su id, esas copias quedarían huérfanas.
 */
export async function rememberDemoIfFree(storage: () => Store, drafts: DraftStore, userId: string): Promise<void> {
  const previous = storedDemo(storage);
  if (previous && previous !== userId && (await pendingDemoText(drafts, previous))?.length !== 0) return;
  rememberDemo(storage, userId);
}

export function forgetDemo(storage: () => Store, userId: string): void {
  try {
    if (storage().getItem(DEMO_USER_KEY) === userId) storage().removeItem(DEMO_USER_KEY);
  } catch {
    // sin almacenamiento
  }
}

/** El texto de una copia, con sus párrafos y separadores. */
export function draftText(doc: DocNode): string {
  return (doc.content ?? [])
    .map((block) => (block.type === "horizontalRule" ? "* * *" : docToText(block)))
    .filter(Boolean)
    .join("\n\n");
}

/** Los textos sin guardar de esa cuenta, del más reciente al más antiguo. null: no se pudieron leer. */
export async function pendingDemoText(drafts: DraftStore, userId: string): Promise<string[] | null> {
  try {
    const all = await within(drafts.listForUser(userId));
    if (all === TIMED_OUT) return null;
    return all.sort((a, b) => b.updatedAt - a.updatedAt).map((d) => draftText(d.content)).filter(Boolean);
  } catch {
    return null;
  }
}
