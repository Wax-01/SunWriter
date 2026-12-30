// «Abre esta escena con el cursor en la hoja», pedido desde otra página o antes de que la hoja exista. Vive en memoria:
// una recarga no lo repite.
let wanted: { sceneId: string; mayTake: () => boolean } | null = null;

/** `mayTake` se pregunta al montarse la hoja, que puede ser mucho después: si la persona ya está en otra cosa, no. */
export function requestSheetFocus(sceneId: string, mayTake: () => boolean = () => true) {
  wanted = { sceneId, mayTake };
}

/** La persona se puso a hacer otra cosa: lo pedido ya no vale. Con `sceneId`, solo si lo pedido es esa escena. */
export function cancelSheetFocus(sceneId?: string) {
  if (sceneId === undefined || wanted?.sceneId === sceneId) wanted = null;
}

/** true una sola vez, para la escena pedida y si todavía se puede. Si ya no se puede, la petición se descarta. */
export function takeSheetFocus(sceneId: string): boolean {
  if (wanted?.sceneId !== sceneId) return false;
  const { mayTake } = wanted;
  wanted = null;
  return mayTake();
}
