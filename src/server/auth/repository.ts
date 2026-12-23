// Acceso a datos de autenticación (SQL directo). Corre como sunwriter_app, sin withUser:
// estas tablas no son del dominio y app_user no tiene permisos sobre ellas.
// Cada operación que debe ser atómica lo es en una sola sentencia SQL.
import type { Sql, TransactionSql } from "postgres";

export type Db = Sql | TransactionSql;

export type UserRow = {
  id: string; email: string; name: string; password_hash: string; created_at: Date;
  /** Con fecha, la cuenta es de demo y deja de valer a esa hora; null = cuenta normal. */
  demo_expires_at: Date | null;
};
export type SessionStage = "mfa_pending" | "full";
export type SessionRow = {
  id: string; user_id: string; stage: SessionStage; mfa_attempts: number; expires_at: Date;
  email: string; name: string; created_at: Date; demo_expires_at: Date | null;
};
export type MfaConfigRow = { user_id: string; totp_secret_sealed: string; status: "PENDING_VERIFICATION" | "ACTIVE" };

const UNIQUE_VIOLATION = "23505";

export async function insertUser(db: Db, u: { email: string; name: string; passwordHash: string }): Promise<UserRow | null> {
  try {
    const [row] = await db<UserRow[]>`
      INSERT INTO sunwriter.users (email, name, password_hash)
      VALUES (${u.email}, ${u.name}, ${u.passwordHash})
      RETURNING id, email, name, password_hash, created_at, demo_expires_at`;
    return row;
  } catch (err) {
    if ((err as { code?: string }).code === UNIQUE_VIOLATION) return null; // email ya registrado
    throw err;
  }
}

export async function insertDemoUser(
  db: Db, u: { email: string; name: string; passwordHash: string; demoExpiresAt: Date },
): Promise<UserRow> {
  const [row] = await db<UserRow[]>`
    INSERT INTO sunwriter.users (email, name, password_hash, demo_expires_at)
    VALUES (${u.email}, ${u.name}, ${u.passwordHash}, ${u.demoExpiresAt})
    RETURNING id, email, name, password_hash, created_at, demo_expires_at`;
  return row;
}

/** Borra la cuenta y, en cascada, sus sesiones, su 2FA y todo su dominio. */
export async function deleteUser(db: Db, userId: string): Promise<void> {
  await db`DELETE FROM sunwriter.users WHERE id = ${userId}`;
}

/** Como deleteUser, para las demos vencidas. Las cuentas normales tienen NULL y no coinciden. */
export async function deleteExpiredDemoUsers(db: Db): Promise<number> {
  const result = await db`DELETE FROM sunwriter.users WHERE demo_expires_at <= now()`;
  return result.count;
}

/** Ids de todas las cuentas, para tareas de mantenimiento que recorren usuarios. */
export async function listUserIds(db: Db): Promise<string[]> {
  const rows = await db<{ id: string }[]>`SELECT id FROM sunwriter.users`;
  return rows.map((r) => r.id);
}

export async function findUserByEmail(db: Db, email: string): Promise<UserRow | null> {
  const [row] = await db<UserRow[]>`
    SELECT id, email, name, password_hash, created_at, demo_expires_at FROM sunwriter.users WHERE email = ${email}`;
  return row ?? null;
}

export async function findUserById(db: Db, id: string): Promise<UserRow | null> {
  const [row] = await db<UserRow[]>`
    SELECT id, email, name, password_hash, created_at, demo_expires_at FROM sunwriter.users WHERE id = ${id}`;
  return row ?? null;
}

export async function updatePasswordHash(db: Db, userId: string, passwordHash: string): Promise<void> {
  await db`UPDATE sunwriter.users SET password_hash = ${passwordHash} WHERE id = ${userId}`;
}

// --- Sesiones --------------------------------------------------------------------------

export async function insertSession(
  db: Db, s: { userId: string; tokenHash: string; stage: SessionStage; expiresAt: Date },
): Promise<void> {
  await db`
    INSERT INTO sunwriter.sessions (user_id, token_hash, stage, expires_at)
    VALUES (${s.userId}, ${s.tokenHash}, ${s.stage}, ${s.expiresAt})`;
}

/** Solo sesiones vigentes; incluye los datos del usuario para no hacer otra consulta. */
export async function findSessionByTokenHash(db: Db, tokenHash: string): Promise<SessionRow | null> {
  const [row] = await db<SessionRow[]>`
    SELECT s.id, s.user_id, s.stage, s.mfa_attempts, s.expires_at, u.email, u.name, u.created_at, u.demo_expires_at
    FROM sunwriter.sessions s JOIN sunwriter.users u ON u.id = s.user_id
    WHERE s.token_hash = ${tokenHash} AND s.expires_at > now()`;
  return row ?? null;
}

export async function deleteSession(db: Db, sessionId: string): Promise<void> {
  await db`DELETE FROM sunwriter.sessions WHERE id = ${sessionId}`;
}

export async function deleteSessionByTokenHash(db: Db, tokenHash: string): Promise<void> {
  await db`DELETE FROM sunwriter.sessions WHERE token_hash = ${tokenHash}`;
}

/** Suma un intento fallido de forma atómica y devuelve el total (null si la sesión ya no existe). */
export async function incrementMfaAttempts(db: Db, sessionId: string): Promise<number | null> {
  const [row] = await db<{ mfa_attempts: number }[]>`
    UPDATE sunwriter.sessions SET mfa_attempts = mfa_attempts + 1
    WHERE id = ${sessionId} RETURNING mfa_attempts`;
  return row?.mfa_attempts ?? null;
}

export async function deleteExpiredSessions(db: Db): Promise<number> {
  const result = await db`DELETE FROM sunwriter.sessions WHERE expires_at <= now()`;
  return result.count;
}

// --- 2FA -------------------------------------------------------------------------------

export async function findMfaConfig(db: Db, userId: string): Promise<MfaConfigRow | null> {
  const [row] = await db<MfaConfigRow[]>`
    SELECT user_id, totp_secret_sealed, status FROM sunwriter.mfa_configs WHERE user_id = ${userId}`;
  return row ?? null;
}

/**
 * Crea o reemplaza la configuración pendiente. El WHERE impide en SQL re-aprovisionar un 2FA
 * ACTIVE aunque dos peticiones lleguen a la vez: devuelve false si ya estaba activo.
 */
export async function upsertPendingMfa(db: Db, userId: string, sealedSecret: string): Promise<boolean> {
  const rows = await db`
    INSERT INTO sunwriter.mfa_configs (user_id, totp_secret_sealed, status)
    VALUES (${userId}, ${sealedSecret}, 'PENDING_VERIFICATION')
    ON CONFLICT (user_id) DO UPDATE
      SET totp_secret_sealed = EXCLUDED.totp_secret_sealed, created_at = now(), last_used_step = NULL
      WHERE sunwriter.mfa_configs.status <> 'ACTIVE'
    RETURNING user_id`;
  return rows.length === 1;
}

export async function activateMfa(db: Db, userId: string): Promise<boolean> {
  const result = await db`
    UPDATE sunwriter.mfa_configs SET status = 'ACTIVE', activated_at = now()
    WHERE user_id = ${userId} AND status = 'PENDING_VERIFICATION'`;
  return result.count === 1;
}

export async function updateSealedSecret(db: Db, userId: string, sealedSecret: string): Promise<void> {
  await db`UPDATE sunwriter.mfa_configs SET totp_secret_sealed = ${sealedSecret} WHERE user_id = ${userId}`;
}

/** Anti-replay atómico: solo acepta un time-step mayor que el último usado. */
export async function markTotpStepUsed(db: Db, userId: string, step: number): Promise<boolean> {
  const result = await db`
    UPDATE sunwriter.mfa_configs SET last_used_step = ${step}
    WHERE user_id = ${userId} AND (last_used_step IS NULL OR last_used_step < ${step})`;
  return result.count === 1;
}

export async function replaceBackupCodes(db: Db, userId: string, codeHashes: string[]): Promise<void> {
  await db`DELETE FROM sunwriter.backup_codes WHERE user_id = ${userId}`;
  for (const hash of codeHashes) {
    await db`INSERT INTO sunwriter.backup_codes (user_id, code_hash) VALUES (${userId}, ${hash})`;
  }
}

/** Un solo uso real: el UPDATE condicional gana o pierde de forma atómica. */
export async function consumeBackupCode(db: Db, userId: string, codeHash: string): Promise<boolean> {
  const result = await db`
    UPDATE sunwriter.backup_codes SET used_at = now()
    WHERE user_id = ${userId} AND code_hash = ${codeHash} AND used_at IS NULL`;
  return result.count === 1;
}

export async function countUnusedBackupCodes(db: Db, userId: string): Promise<number> {
  const [{ n }] = await db<{ n: number }[]>`
    SELECT count(*)::int AS n FROM sunwriter.backup_codes WHERE user_id = ${userId} AND used_at IS NULL`;
  return n;
}

export async function deleteMfa(db: Db, userId: string): Promise<void> {
  await db`DELETE FROM sunwriter.backup_codes WHERE user_id = ${userId}`;
  await db`DELETE FROM sunwriter.mfa_configs WHERE user_id = ${userId}`;
}
