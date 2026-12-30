/** A qué distancia de un borde, en píxeles, el puntero hace aparecer su botón. */
export const EDGE_REACH = 48;

export type Edge = "left" | "right";

/** El borde que el puntero tiene cerca, o null. `x` y la caja van en las mismas coordenadas. */
export function nearEdge(x: number, box: { left: number; right: number }, reach = EDGE_REACH): Edge | null {
  if (x < box.left || x > box.right) return null;
  const toLeft = x - box.left;
  const toRight = box.right - x;
  // En una caja muy estrecha los dos quedan a tiro: gana el más cercano.
  if (Math.min(toLeft, toRight) > reach) return null;
  return toLeft <= toRight ? "left" : "right";
}
