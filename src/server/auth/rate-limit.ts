// Límite de intentos con contadores de ventana fija en Postgres.
// Ventana fija: simple y atómica; su defecto conocido es que en el borde entre dos ventanas se
// pueden concentrar hasta 2× intentos. Para frenar fuerza bruta es suficiente.
import { createHash } from "node:crypto";
import type { Db } from "./repository";

export type Limit = { max: number; windowSeconds: number };

const keyOf = (raw: string) => createHash("sha256").update(raw).digest("hex");

/** Intentos registrados en la ventana actual (sin sumar). */
export async function peekHits(db: Db, raw: string, limit: Limit): Promise<{ hits: number; retryAfterSeconds: number }> {
  const [row] = await db<{ hits: number | null; retry: number }[]>`
    WITH w AS (SELECT date_bin(make_interval(secs => ${limit.windowSeconds}), now(), 'epoch'::timestamptz) AS start)
    SELECT
      (SELECT hits FROM sunwriter.rate_limits r WHERE r.key = ${keyOf(raw)} AND r.window_start = w.start) AS hits,
      ceil(extract(epoch FROM w.start + make_interval(secs => ${limit.windowSeconds}) - now()))::int AS retry
    FROM w`;
  return { hits: row.hits ?? 0, retryAfterSeconds: Math.max(1, row.retry) };
}

/** Suma un intento de forma atómica y devuelve el total de la ventana. */
export async function hit(db: Db, raw: string, limit: Limit): Promise<number> {
  const [row] = await db<{ hits: number }[]>`
    INSERT INTO sunwriter.rate_limits (key, window_start)
    VALUES (${keyOf(raw)}, date_bin(make_interval(secs => ${limit.windowSeconds}), now(), 'epoch'::timestamptz))
    ON CONFLICT (key, window_start) DO UPDATE SET hits = sunwriter.rate_limits.hits + 1
    RETURNING hits`;
  return row.hits;
}

/** Si alguna clave ya alcanzó su máximo, devuelve los segundos hasta que se libere. */
export async function firstExceeded(db: Db, checks: [string, Limit][]): Promise<number | null> {
  for (const [raw, limit] of checks) {
    const { hits, retryAfterSeconds } = await peekHits(db, raw, limit);
    if (hits >= limit.max) return retryAfterSeconds;
  }
  return null;
}

export async function hitAll(db: Db, checks: [string, Limit][]): Promise<void> {
  for (const [raw, limit] of checks) await hit(db, raw, limit);
}

/** Borra ventanas viejas (se llamará desde la tarea periódica de mantenimiento). */
export async function deleteOldWindows(db: Db, olderThanSeconds = 24 * 60 * 60): Promise<number> {
  const r = await db`DELETE FROM sunwriter.rate_limits WHERE window_start < now() - make_interval(secs => ${olderThanSeconds})`;
  return r.count;
}
