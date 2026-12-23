/**
 * ¿Puede algo que ocurre al llegar una respuesta llevarse el foco? Solo si la persona no está ya en otro sitio: el
 * foco está en ninguna parte (`body`) o sigue en `from`, el lugar desde el que se pidió o que la respuesta quita.
 */
export function mayTakeFocus<T>(active: T | null, body: T | null, from?: { contains(node: T): boolean } | null): boolean {
  return active === null || active === body || Boolean(from?.contains(active));
}
