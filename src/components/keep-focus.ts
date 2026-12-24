// Un botón se deshabilita mientras envía y el navegador le quita el foco: se le devuelve al terminar, salvo que la
// persona ya esté en otro sitio.
import { mayTakeFocus } from "@/lib/editor/focus";

export function keepFocus(): () => void {
  const from = document.activeElement as HTMLElement | null;
  return () =>
    requestAnimationFrame(() => {
      if (from?.isConnected && mayTakeFocus<Node>(document.activeElement, document.body)) from.focus();
    });
}
