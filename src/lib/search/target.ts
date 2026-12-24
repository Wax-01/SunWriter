// El resultado al que se quiere saltar, hasta que la hoja de su escena lo recoge: puede estar en otro libro, con
// otra pantalla del editor. Vive en memoria, como sheet-focus.ts: una recarga no lo repite.
import type { FragmentMatch } from "./locate";

export type JumpTarget = FragmentMatch & { sceneId: string };

let pending: JumpTarget | null = null;

/** null descarta el que hubiera. */
export function requestTarget(target: JumpTarget | null) {
  pending = target;
}

/** Una sola vez y solo en su escena. */
export function takeTarget(sceneId: string): JumpTarget | null {
  if (pending?.sceneId !== sceneId) return null;
  const target = pending;
  pending = null;
  return target;
}

/** Al pasar a otra escena, el que esperaba ya no viene al caso. */
export function keepTargetFor(sceneId: string | null) {
  if (pending && pending.sceneId !== sceneId) pending = null;
}
