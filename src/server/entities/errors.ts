// Errores de dominio de fichas, grupos y tipos. La capa HTTP traduce cada código a su estado.
export type EntityErrorCode =
  | "not_found" | "version_conflict" | "invalid_input" | "invalid_extra" | "invalid_template"
  | "duplicate_name" | "limit_reached" | "last_group" | "group_not_empty" | "invalid_move" | "stale_move";

export class EntityError extends Error {
  constructor(readonly code: EntityErrorCode, message: string, readonly details?: unknown) {
    super(message);
  }
}

export const notFound = (message: string) => new EntityError("not_found", message);
export const conflict = (what: string, currentVersion: number) =>
  new EntityError("version_conflict", `${what} se guardó desde otro lugar.`, { currentVersion });

/**
 * La BD rechazó un nombre de grupo o de tipo repetido. Su lower() depende de la configuración regional y no
 * siempre coincide con el de JavaScript, así que su índice único tiene la última palabra.
 */
export function isNameClash(err: unknown): boolean {
  const { code, constraint_name } = err as { code?: string; constraint_name?: string };
  return code === "23505" && !!constraint_name?.endsWith("_name_key");
}
