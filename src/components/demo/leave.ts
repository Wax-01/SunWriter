// Pasar de una demo a una cuenta: la sesión ya cambió, así que se borran las copias locales de la demo, se avisa a
// las demás pestañas y se recarga la página entera, como al cerrar sesión (ADR 0015).
import { announceSignOut, closeSession, getDraftStore } from "@/components/editor/session";
import { forgetDemo } from "@/lib/demo/pending";
import { clearDrafts } from "@/lib/editor/autosave";

/** Borra las copias locales de una demo que ya no tiene la sesión. false: no consta que se borraran. */
export async function dropDemoDrafts(demoUserId: string): Promise<boolean> {
  announceSignOut(demoUserId); // las demás pestañas dejan de escribir copias antes de borrarlas
  closeSession();
  await new Promise((resolve) => setTimeout(resolve, 200));
  return clearDrafts(getDraftStore(), demoUserId);
}

export async function leaveDemo(demoUserId: string, url: string): Promise<void> {
  // Si no consta que se borraron, se sigue recordando la demo.
  if (await dropDemoDrafts(demoUserId)) forgetDemo(() => window.localStorage, demoUserId);
  window.location.assign(url);
}
