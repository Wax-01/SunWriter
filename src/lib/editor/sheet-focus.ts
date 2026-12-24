// «Abre esta escena con el cursor en la hoja», pedido desde otra página. Vive en memoria: una recarga no lo repite.
let wanted: string | null = null;

export function requestSheetFocus(sceneId: string) {
  wanted = sceneId;
}

/** true una sola vez, para la escena pedida. */
export function takeSheetFocus(sceneId: string): boolean {
  if (wanted !== sceneId) return false;
  wanted = null;
  return true;
}
