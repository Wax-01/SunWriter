// Errores de dominio de la escaleta. La capa HTTP traduce cada código a su estado.
export type OutlineErrorCode =
  | "not_found" | "version_conflict" | "invalid_entity" | "unknown_column" | "column_not_empty";

export class OutlineError extends Error {
  constructor(readonly code: OutlineErrorCode, message: string, readonly details?: unknown) {
    super(message);
  }
}
