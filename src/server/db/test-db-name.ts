// Nombre de la BD de las pruebas de integración. Va interpolado en DROP DATABASE ... WITH (FORCE),
// así que se valida antes de conectarse: nunca puede apuntar a la BD de desarrollo ni inyectar SQL.
export const DEFAULT_TEST_DB_NAME = "sunwriter_test";

const VALID_NAME = /^sunwriter_test[a-z0-9_]*$/;
const MAX_LENGTH = 63; // Postgres trunca en silencio los identificadores más largos

export function resolveTestDbName(raw: string | undefined): string {
  if (raw === undefined || raw === "") return DEFAULT_TEST_DB_NAME;
  if (!VALID_NAME.test(raw) || raw.length > MAX_LENGTH) {
    throw new Error(
      `TEST_DB_NAME inválido: ${JSON.stringify(raw)}. Debe empezar por ${DEFAULT_TEST_DB_NAME}, ` +
        `solo minúsculas, números y _, máximo ${MAX_LENGTH} caracteres.`,
    );
  }
  return raw;
}
