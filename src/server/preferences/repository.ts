// Acceso a datos de las preferencias (SQL directo). Recibe la transacción de withUser(): RLS deja ver y
// escribir solo la fila de la cuenta, así que aquí no aparece owner_id (lo pone el DEFAULT de la columna).
import type { TransactionSql } from "postgres";
import type { PreferencesUpdate } from "./schemas";

type Tx = TransactionSql;

/** Lo guardado tal cual (sin valores por defecto); null si la cuenta nunca guardó nada. */
export async function getStored(tx: Tx): Promise<unknown> {
  const [row] = await tx<{ preferences: unknown }[]>`SELECT preferences FROM sunwriter.user_preferences`;
  return row?.preferences ?? null;
}

/**
 * Guarda solo los campos del parche: `||` de jsonb reemplaza esas claves y conserva las demás, en una sola
 * sentencia atómica. Dos parches con campos distintos (dos pestañas) no se pisan; con el mismo campo gana el último.
 */
export async function mergeStored(tx: Tx, patch: PreferencesUpdate): Promise<unknown> {
  const [row] = await tx<{ preferences: unknown }[]>`
    INSERT INTO sunwriter.user_preferences (preferences)
    VALUES (${tx.json(patch as Parameters<Tx["json"]>[0])}::jsonb)
    ON CONFLICT (owner_id) DO UPDATE
      SET preferences = sunwriter.user_preferences.preferences || EXCLUDED.preferences
    RETURNING preferences`;
  return row.preferences;
}
