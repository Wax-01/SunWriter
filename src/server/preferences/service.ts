// Casos de uso de las preferencias de la cuenta. Todo corre dentro de withUser(): RLS aísla a cada cuenta.
import type { Sql, TransactionSql } from "postgres";
import { withUser } from "../db/with-user";
import * as repo from "./repository";
import { resolvePreferences, type Preferences, type PreferencesUpdate } from "./schemas";

export type PreferencesDeps = { sql: Sql };

export function createPreferencesService(deps: PreferencesDeps) {
  const as = <T>(userId: string, fn: (tx: TransactionSql) => Promise<T>) => withUser(deps.sql, userId, fn);

  return {
    /** Las preferencias de la cuenta; sin nada guardado, los valores por defecto. */
    getPreferences: (userId: string): Promise<Preferences> =>
      as(userId, async (tx) => resolvePreferences(await repo.getStored(tx))),

    /** Actualización parcial: solo cambia los campos recibidos. Devuelve las preferencias completas. */
    updatePreferences: (userId: string, patch: PreferencesUpdate): Promise<Preferences> =>
      as(userId, async (tx) => resolvePreferences(await repo.mergeStored(tx, patch))),
  };
}

export type PreferencesService = ReturnType<typeof createPreferencesService>;
