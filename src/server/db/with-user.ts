// Ejecuta fn dentro de una transacción con la identidad del usuario para RLS.
//  - SET LOCAL ROLE app_user: a partir de aquí solo se ven tablas del dominio, y RLS aplica.
//  - set_config(..., true): el user_id vale solo para esta transacción. Con el pooler de Supabase
//    en modo transacción la conexión se reutiliza para otro usuario justo después, así que un SET
//    de sesión (sin LOCAL) filtraría la identidad entre peticiones.
// Si el código olvida usar withUser, la conexión sigue como sunwriter_app, que no tiene permisos
// sobre el dominio: la consulta falla con "permission denied" en vez de devolver datos.
import type { Sql, TransactionSql } from "postgres";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type WithUserOptions = {
  /** Varias lecturas que deben ver el mismo momento (p. ej. el libro entero que se exporta). */
  isolation?: "repeatable read";
};

export async function withUser<T>(
  sql: Sql, userId: string, fn: (tx: TransactionSql) => Promise<T>, { isolation }: WithUserOptions = {},
): Promise<T> {
  if (!UUID_RE.test(userId)) throw new Error("withUser: userId no es un UUID");
  const run = async (tx: TransactionSql) => {
    await tx`SET LOCAL ROLE app_user`;
    await tx`SELECT set_config('app.user_id', ${userId}, true)`;
    return fn(tx);
  };
  return (isolation ? sql.begin(`isolation level ${isolation}`, run) : sql.begin(run)) as Promise<T>;
}
