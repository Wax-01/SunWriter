// Strategy Pattern para el segundo factor: TOTP o código de respaldo, intercambiables.
// Portado de github.com/Wax-01/MFA (strategies.py). Las operaciones de BD se inyectan, así la
// lógica se prueba sin Postgres y la atomicidad queda en SQL, donde corresponde.
import { hashBackupCode } from "./backup-codes";
import { verifyTotp } from "./totp";

export type SecondFactorMethod = "totp" | "backup";

export type MfaContext = { userId: string; totpSecret: string };

export type VerificationResult =
  | { ok: true; detail: string }
  | { ok: false; reason: "invalid" | "replay" };

export interface SecondFactorStrategy {
  readonly method: SecondFactorMethod;
  verify(ctx: MfaContext, code: string): Promise<VerificationResult>;
}

export type TotpDeps = {
  /**
   * Anti-replay atómico: UPDATE mfa_configs SET last_used_step = $step
   * WHERE user_id = $id AND (last_used_step IS NULL OR last_used_step < $step).
   * Devuelve false si no actualizó (código ya usado, o una petición concurrente ganó).
   * Reemplaza la caché en memoria de MFA, que no funciona con varias instancias serverless.
   */
  markStepUsed(userId: string, step: number): Promise<boolean>;
  now?: () => number;
};

const WINDOW_LABEL = { 0: "reloj sincronizado", [-1]: "reloj ~30 s atrasado", 1: "reloj ~30 s adelantado" } as const;

export function totpStrategy(deps: TotpDeps): SecondFactorStrategy {
  return {
    method: "totp",
    async verify(ctx, code) {
      const match = verifyTotp(ctx.totpSecret, code, deps.now?.() ?? Date.now());
      if (!match) return { ok: false, reason: "invalid" };
      if (!(await deps.markStepUsed(ctx.userId, match.step))) return { ok: false, reason: "replay" };
      return { ok: true, detail: WINDOW_LABEL[match.window] };
    },
  };
}

export type BackupDeps = {
  /** UPDATE backup_codes SET used_at = now() WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL */
  consumeBackupCode(userId: string, codeHash: string): Promise<boolean>;
  pepper: Buffer;
};

export function backupCodeStrategy(deps: BackupDeps): SecondFactorStrategy {
  return {
    method: "backup",
    async verify(ctx, code) {
      const consumed = await deps.consumeBackupCode(ctx.userId, hashBackupCode(code, deps.pepper));
      return consumed ? { ok: true, detail: "código de respaldo consumido" } : { ok: false, reason: "invalid" };
    },
  };
}
