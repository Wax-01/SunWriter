// Pool de conexiones de la app (rol sunwriter_app). Uno por proceso: en desarrollo se guarda en
// globalThis para que la recarga en caliente de Next no abra un pool nuevo en cada cambio.
import "server-only";
import postgres, { type Sql } from "postgres";
import { getEnv } from "../env";

const g = globalThis as unknown as { __sunwriterSql?: Sql };

export function getSql(): Sql {
  // max bajo: en Vercel cada instancia serverless tiene su propio pool, y el pooler de Supabase
  // (modo transacción) es quien reparte las conexiones reales a Postgres.
  // prepare: false porque ese modo no admite prepared statements.
  // max_pipeline: 1 porque con varias consultas encadenadas en una conexión, ese modo las deja colgadas.
  g.__sunwriterSql ??= postgres(getEnv().databaseUrl, { max: 3, prepare: false, max_pipeline: 1, onnotice: () => {} });
  return g.__sunwriterSql;
}
