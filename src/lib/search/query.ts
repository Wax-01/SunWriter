// La consulta antes de pedirla, con la misma limpieza y los mismos topes que el servidor: lo que este rechazaría no
// se envía, y así no gasta del límite de peticiones.
import { cleanQuery } from "../../server/search/text";

/** Los de src/server/search/schemas.ts (ese módulo usa `Buffer`): una prueba comprueba que coinciden. */
export const QUERY_MIN = 2;
export const QUERY_MAX = 100;

export type Query = { text: string; problem: "too_short" | "too_long" | null };

export function readQuery(input: string): Query {
  const text = cleanQuery(input);
  // Por caracteres, no por unidades UTF-16: un emoji cuenta uno.
  const length = Array.from(text).length;
  return { text, problem: length < QUERY_MIN ? "too_short" : length > QUERY_MAX ? "too_long" : null };
}
