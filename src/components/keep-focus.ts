// Un botón se deshabilita mientras envía y el navegador le quita el foco: se le devuelve al terminar, salvo que la
// persona ya esté en otro sitio.
import { mayTakeFocus } from "@/lib/editor/focus";

/** Cuántos fotogramas se espera a que se habilite (alrededor de un segundo). */
const TRIES = 60;

export function keepFocus(from = document.activeElement as HTMLElement | null): () => void {
  return () => {
    let left = TRIES;
    const restore = () => {
      if (!from?.isConnected || !mayTakeFocus<Node>(document.activeElement, document.body)) return;
      // Puede que la pantalla aún no lo haya habilitado, y un elemento deshabilitado ignora `focus()`.
      if (from.matches(":disabled") && --left > 0) return void requestAnimationFrame(restore);
      from.focus();
    };
    requestAnimationFrame(restore);
  };
}
