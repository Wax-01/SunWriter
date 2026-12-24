// Freno de las búsquedas: un contador por usuario y un tiempo máximo por consulta SQL. Lo comparten la
// búsqueda en el libro, la de la saga y las apariciones de una ficha.
import type { Sql, TransactionSql } from "postgres";
import { hit, peekHits, type Limit } from "../auth/rate-limit";
import { withUser } from "../db/with-user";

export const SEARCH_LIMIT: Limit = { max: 60, windowSeconds: 60 };
/** Por consulta SQL, no por petición completa. */
export const SEARCH_TIMEOUT_MS = 3000;

const QUERY_CANCELED = "57014";

export class SearchLimitError extends Error {
  constructor(readonly code: "rate_limited" | "search_timeout", message: string, readonly retryAfterSeconds?: number) {
    super(message);
  }
}

export type SearchGuardOptions = { limit?: Limit; timeoutMs?: number };

/**
 * Como withUser(), pero gastando una petición del límite y con statement_timeout. El contador va en su propia
 * transacción (con el rol de la app): así cuenta aunque la búsqueda termine en 404 o en 503.
 */
export function createSearchGuard(sql: Sql, { limit = SEARCH_LIMIT, timeoutMs = SEARCH_TIMEOUT_MS }: SearchGuardOptions = {}) {
  return async function guarded<T>(userId: string, fn: (tx: TransactionSql) => Promise<T>): Promise<T> {
    const key = `search:user:${userId}`;
    if ((await hit(sql, key, limit)) > limit.max) {
      const { retryAfterSeconds } = await peekHits(sql, key, limit);
      throw new SearchLimitError("rate_limited", "Demasiadas búsquedas seguidas. Espera un momento.", retryAfterSeconds);
    }
    try {
      return await withUser(sql, userId, async (tx) => {
        await tx`SELECT set_config('statement_timeout', ${String(timeoutMs)}, true)`;
        return fn(tx);
      });
    } catch (err) {
      if ((err as { code?: string }).code !== QUERY_CANCELED) throw err;
      throw new SearchLimitError("search_timeout", "La búsqueda tardó demasiado. Prueba con un texto más largo.");
    }
  };
}
