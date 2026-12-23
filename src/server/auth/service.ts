// Casos de uso de autenticación: registro, login, step-up con 2FA, aprovisionamiento y cierre de sesión.
// No conoce HTTP ni cookies (eso está en http.ts): recibe y devuelve tokens.
import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { generateBackupCodes, hashBackupCode } from "./backup-codes";
import { ensureTransition, MfaStateError, MfaStatus, requiresSecondFactor } from "./mfa-state";
import { hashPassword, needsRehash, verifyAgainstDummy, verifyPassword } from "./password";
import { firstExceeded, hit, hitAll, peekHits, type Limit } from "./rate-limit";
import * as repo from "./repository";
import { backupCodeStrategy, totpStrategy, type SecondFactorMethod } from "./second-factor";
import { needsReseal, open, seal, type Keyring } from "./secret-box";
import { hashSessionToken, isDemoToken, newSessionToken } from "./session-token";
import { generateTotpSecret, otpauthUri } from "./totp";

export type AuthDeps = {
  sql: Sql;
  keyring: Keyring;
  backupPepper: Buffer;
  issuer?: string;
  /** Duración de una sesión completa. */
  sessionTtlMs?: number;
  /** Duración de la sesión intermedia entre la contraseña y el segundo factor (en MFA: 5 min). */
  pendingTtlMs?: number;
  /** Intentos de segundo factor por sesión intermedia antes de invalidarla. */
  maxMfaAttempts?: number;
  now?: () => number;
  limits?: Partial<AuthLimits>;
};

/** Máximos por ventana. Valores iniciales; ajustables sin tocar la lógica. */
export type AuthLimits = {
  /** Fallos de login por IP + email: el límite estricto contra fuerza bruta a una cuenta. */
  loginIpEmail: Limit;
  /** Fallos de login por IP, contra una IP que prueba muchas cuentas. */
  loginIp: Limit;
  /** Fallos de login por email desde cualquier IP. Alto a propósito: un límite bajo permitiría
   *  bloquear la cuenta de otra persona fallando con su email. */
  loginEmail: Limit;
  /** Fallos de segundo factor por usuario, sumando todas sus sesiones intermedias. */
  mfaUser: Limit;
  /** Registros por IP (cuenta todos los intentos). */
  registerIp: Limit;
  /** Cuentas de demo creadas por IP (cuenta todos los intentos). */
  demoIp: Limit;
};

const MIN15 = 15 * 60;
export const DEFAULT_LIMITS: AuthLimits = {
  loginIpEmail: { max: 5, windowSeconds: MIN15 },
  loginIp: { max: 50, windowSeconds: MIN15 },
  loginEmail: { max: 100, windowSeconds: MIN15 },
  mfaUser: { max: 10, windowSeconds: MIN15 },
  registerIp: { max: 10, windowSeconds: 60 * 60 },
  demoIp: { max: 5, windowSeconds: 60 * 60 },
};

export type AuthErrorCode =
  | "rate_limited"
  | "email_taken" | "invalid_credentials" | "unauthenticated" | "mfa_required" | "invalid_code"
  | "code_reused" | "too_many_attempts" | "mfa_already_active" | "mfa_not_pending" | "mfa_not_active"
  | "demo_expired" | "demo_restricted" | "already_authenticated";

export class AuthError extends Error {
  constructor(readonly code: AuthErrorCode, message: string, readonly details?: Record<string, unknown>) {
    super(message);
  }
}

export type PublicUser = { id: string; email: string; name: string; createdAt: Date; demoExpiresAt: Date | null };
export type IssuedSession = {
  token: string;
  stage: repo.SessionStage;
  expiresAt: Date;
  /** Solo si la cookie debe durar más que la sesión (demo: para poder avisar de que venció). */
  cookieExpiresAt?: Date;
};
export type CurrentSession = { sessionId: string; stage: repo.SessionStage; expiresAt: Date; user: PublicUser };

const DAY_MS = 24 * 60 * 60 * 1000;
/** Lo que dura una cuenta de demo, sin extensión. */
export const DEMO_TTL_MS = DAY_MS;
/** La cookie de una demo sobrevive a la cuenta este tiempo, para responder demo_expired (ADR 0009). */
export const DEMO_COOKIE_GRACE_MS = 7 * DAY_MS;
const DEMO_NAME = "Demo";
/** No tiene el formato de un hash: verifyPassword lo rechaza siempre. */
const UNUSABLE_PASSWORD_HASH = "!";

/** El 401 de una petición sin sesión vigente: una demo vencida se distingue por el prefijo de su token. */
export function unauthenticatedError(token: string | undefined, message = "Inicia sesión para continuar."): AuthError {
  return isDemoToken(token)
    ? new AuthError("demo_expired", "La demo venció.")
    : new AuthError("unauthenticated", message);
}

export function createAuthService(deps: AuthDeps) {
  const { sql, keyring, backupPepper } = deps;
  const issuer = deps.issuer ?? "SunWriter";
  const sessionTtlMs = deps.sessionTtlMs ?? 14 * DAY_MS;
  const pendingTtlMs = deps.pendingTtlMs ?? 5 * 60 * 1000;
  const maxMfaAttempts = deps.maxMfaAttempts ?? 5;
  const now = deps.now ?? Date.now;
  const limits: AuthLimits = { ...DEFAULT_LIMITS, ...deps.limits };

  async function assertNotLimited(checks: [string, Limit][]) {
    const retryAfterSeconds = await firstExceeded(sql, checks);
    if (retryAfterSeconds !== null) {
      throw new AuthError("rate_limited", "Demasiados intentos. Espera unos minutos.", { retryAfterSeconds });
    }
  }

  async function issueSession(db: repo.Db, userId: string, stage: repo.SessionStage): Promise<IssuedSession> {
    const { token, tokenHash } = newSessionToken();
    const expiresAt = new Date(now() + (stage === "full" ? sessionTtlMs : pendingTtlMs));
    await repo.insertSession(db, { userId, tokenHash, stage, expiresAt });
    return { token, stage, expiresAt };
  }

  async function getSession(token: string | undefined): Promise<CurrentSession | null> {
    if (!token) return null;
    const s = await repo.findSessionByTokenHash(sql, hashSessionToken(token));
    if (!s) return null;
    return {
      sessionId: s.id, stage: s.stage, expiresAt: s.expires_at,
      user: {
        id: s.user_id, email: s.email, name: s.name, createdAt: s.created_at, demoExpiresAt: s.demo_expires_at,
      },
    };
  }

  async function requireFullSession(token: string | undefined): Promise<CurrentSession> {
    const s = await getSession(token);
    if (!s) throw unauthenticatedError(token);
    if (s.stage !== "full") throw new AuthError("mfa_required", "Falta verificar el segundo factor.");
    return s;
  }

  /** A una demo no se vuelve a entrar: un 2FA nunca se pediría y no se podría desactivar sin contraseña. */
  function assertNotDemo(s: CurrentSession) {
    if (s.user.demoExpiresAt) throw new AuthError("demo_restricted", "Esta función no está disponible en la demo.");
  }

  /** Descifra el secreto TOTP; si estaba cifrado con una llave anterior, lo vuelve a cifrar (rotación gradual). */
  async function openTotpSecret(cfg: repo.MfaConfigRow): Promise<string> {
    const secret = open(cfg.totp_secret_sealed, cfg.user_id, keyring);
    if (needsReseal(cfg.totp_secret_sealed, keyring)) {
      await repo.updateSealedSecret(sql, cfg.user_id, seal(secret, cfg.user_id, keyring));
    }
    return secret;
  }

  const totp = totpStrategy({ markStepUsed: (userId, step) => repo.markTotpStepUsed(sql, userId, step), now });
  const backup = backupCodeStrategy({
    consumeBackupCode: (userId, hash) => repo.consumeBackupCode(sql, userId, hash),
    pepper: backupPepper,
  });

  function toPublic(u: repo.UserRow): PublicUser {
    return { id: u.id, email: u.email, name: u.name, createdAt: u.created_at, demoExpiresAt: u.demo_expires_at };
  }

  return {
    getSession,

    async register(input: { email: string; name: string; password: string; ip: string }) {
      const ipCheck: [string, Limit][] = [[`register:ip:${input.ip}`, limits.registerIp]];
      await assertNotLimited(ipCheck);
      await hitAll(sql, ipCheck);
      const user = await repo.insertUser(sql, {
        email: input.email, name: input.name, passwordHash: await hashPassword(input.password),
      });
      if (!user) throw new AuthError("email_taken", "Ya existe una cuenta con ese email.");
      // Una cuenta nueva no tiene 2FA: entra directo con sesión completa.
      return { user: toPublic(user), session: await issueSession(sql, user.id, "full") };
    },

    async login(input: { email: string; password: string; ip: string }) {
      const checks: [string, Limit][] = [
        [`login:ip+email:${input.ip}:${input.email}`, limits.loginIpEmail],
        [`login:ip:${input.ip}`, limits.loginIp],
        [`login:email:${input.email}`, limits.loginEmail],
      ];
      // Bloqueado: se rechaza antes de ejecutar scrypt (no gasta CPU ni revela nada).
      await assertNotLimited(checks);
      const user = await repo.findUserByEmail(sql, input.email);
      // Una demo no tiene contraseña utilizable: se trata como un email inexistente, para tardar lo mismo.
      const ok = user && user.password_hash !== UNUSABLE_PASSWORD_HASH
        ? await verifyPassword(input.password, user.password_hash)
        : await verifyAgainstDummy(input.password);
      // Mismo mensaje y mismo tiempo de respuesta exista o no el email.
      if (!user || !ok) {
        await hitAll(sql, checks); // solo cuentan los fallos
        throw new AuthError("invalid_credentials", "Email o contraseña incorrectos.");
      }
      if (needsRehash(user.password_hash)) {
        await repo.updatePasswordHash(sql, user.id, await hashPassword(input.password));
      }
      const mfa = await repo.findMfaConfig(sql, user.id);
      const stage = mfa && requiresSecondFactor(mfa.status) ? "mfa_pending" : "full";
      return { user: toPublic(user), session: await issueSession(sql, user.id, stage) };
    },

    /**
     * Crea la cuenta de una demo, todavía sin sesión: primero se siembra su contenido. El límite se
     * comprueba con el contador ya sumado, para que varias peticiones a la vez no lo salten.
     */
    async createDemoAccount(ip: string): Promise<PublicUser & { demoExpiresAt: Date }> {
      const key = `demo:ip:${ip}`;
      if ((await hit(sql, key, limits.demoIp)) > limits.demoIp.max) {
        const { retryAfterSeconds } = await peekHits(sql, key, limits.demoIp);
        throw new AuthError("rate_limited", "Demasiados intentos. Espera unos minutos.", { retryAfterSeconds });
      }
      const demoExpiresAt = new Date(now() + DEMO_TTL_MS);
      const user = await repo.insertDemoUser(sql, {
        // .invalid está reservado (RFC 2606): la dirección no puede pertenecer a nadie.
        email: `demo-${randomUUID()}@demo.invalid`, name: DEMO_NAME,
        passwordHash: UNUSABLE_PASSWORD_HASH, demoExpiresAt,
      });
      return { ...toPublic(user), demoExpiresAt };
    },

    /** Sesión completa que vence exactamente con la cuenta. */
    async issueDemoSession(userId: string, demoExpiresAt: Date): Promise<IssuedSession> {
      const { token, tokenHash } = newSessionToken({ demo: true });
      await repo.insertSession(sql, { userId, tokenHash, stage: "full", expiresAt: demoExpiresAt });
      return {
        token, stage: "full", expiresAt: demoExpiresAt,
        cookieExpiresAt: new Date(demoExpiresAt.getTime() + DEMO_COOKIE_GRACE_MS),
      };
    },

    /** Deshace una demo que no se pudo terminar de crear. */
    async deleteAccount(userId: string): Promise<void> {
      await repo.deleteUser(sql, userId);
    },

    /** Step-up: canjea una sesión mfa_pending por una completa con un token NUEVO (evita fijación de sesión). */
    async verifySecondFactor(token: string | undefined, method: SecondFactorMethod, code: string): Promise<IssuedSession> {
      const s = token ? await repo.findSessionByTokenHash(sql, hashSessionToken(token)) : null;
      if (!s) throw unauthenticatedError(token, "La sesión expiró. Vuelve a ingresar tu contraseña.");
      if (s.stage !== "mfa_pending") throw new AuthError("mfa_not_pending", "Esta sesión no espera un segundo factor.");
      if (s.mfa_attempts >= maxMfaAttempts) {
        await repo.deleteSession(sql, s.id);
        throw new AuthError("too_many_attempts", "Demasiados intentos. Vuelve a ingresar tu contraseña.");
      }
      // Por usuario y no solo por sesión: si no, volver a iniciar sesión daría intentos infinitos.
      const userCheck: [string, Limit][] = [[`mfa:user:${s.user_id}`, limits.mfaUser]];
      await assertNotLimited(userCheck);
      const cfg = await repo.findMfaConfig(sql, s.user_id);
      if (!cfg || cfg.status !== MfaStatus.ACTIVE) {
        await repo.deleteSession(sql, s.id);
        throw new AuthError("unauthenticated", "Vuelve a ingresar tu contraseña.");
      }

      const result = method === "totp"
        ? await totp.verify({ userId: s.user_id, totpSecret: await openTotpSecret(cfg) }, code)
        : await backup.verify({ userId: s.user_id, totpSecret: "" }, code);

      if (!result.ok) {
        await hitAll(sql, userCheck);
        const attempts = await repo.incrementMfaAttempts(sql, s.id);
        if (attempts === null || attempts >= maxMfaAttempts) {
          await repo.deleteSession(sql, s.id);
          throw new AuthError("too_many_attempts", "Demasiados intentos. Vuelve a ingresar tu contraseña.");
        }
        const attemptsLeft = maxMfaAttempts - attempts;
        throw result.reason === "replay"
          ? new AuthError("code_reused", "Ese código ya se usó. Espera el siguiente.", { attemptsLeft })
          : new AuthError("invalid_code", "Código incorrecto.", { attemptsLeft });
      }

      return sql.begin(async (tx) => {
        await repo.deleteSession(tx, s.id);
        return issueSession(tx, s.user_id, "full");
      }) as Promise<IssuedSession>;
    },

    async mfaStatus(userId: string) {
      const cfg = await repo.findMfaConfig(sql, userId);
      const status: MfaStatus = cfg?.status ?? MfaStatus.NOT_ENROLLED;
      const backupCodesLeft = status === MfaStatus.ACTIVE ? await repo.countUnusedBackupCodes(sql, userId) : 0;
      return { status, backupCodesLeft };
    },

    /** Genera un secreto nuevo (PENDING_VERIFICATION) y devuelve la URI para el QR. */
    async startEnrollment(token: string | undefined) {
      const s = await requireFullSession(token);
      assertNotDemo(s);
      const cfg = await repo.findMfaConfig(sql, s.user.id);
      try {
        ensureTransition(cfg?.status ?? MfaStatus.NOT_ENROLLED, MfaStatus.PENDING_VERIFICATION);
      } catch (err) {
        if (err instanceof MfaStateError) throw new AuthError("mfa_already_active", "El 2FA ya está activo.");
        throw err;
      }
      const secret = generateTotpSecret();
      if (!(await repo.upsertPendingMfa(sql, s.user.id, seal(secret, s.user.id, keyring)))) {
        throw new AuthError("mfa_already_active", "El 2FA ya está activo.");
      }
      return { secret, otpauthUri: otpauthUri({ secret, account: s.user.email, issuer }) };
    },

    /** El primer código válido activa el 2FA. Los códigos de respaldo se muestran una sola vez. */
    async activateEnrollment(token: string | undefined, code: string) {
      const s = await requireFullSession(token);
      assertNotDemo(s);
      const cfg = await repo.findMfaConfig(sql, s.user.id);
      if (!cfg || cfg.status !== MfaStatus.PENDING_VERIFICATION) {
        throw new AuthError("mfa_not_pending", "Primero genera el código QR.");
      }
      const result = await totp.verify({ userId: s.user.id, totpSecret: await openTotpSecret(cfg) }, code);
      if (!result.ok) {
        throw result.reason === "replay"
          ? new AuthError("code_reused", "Ese código ya se usó. Espera el siguiente.")
          : new AuthError("invalid_code", "Código incorrecto.");
      }
      const backupCodes = generateBackupCodes();
      await sql.begin(async (tx) => {
        if (!(await repo.activateMfa(tx, s.user.id))) throw new AuthError("mfa_not_pending", "Primero genera el código QR.");
        await repo.replaceBackupCodes(tx, s.user.id, backupCodes.map((c) => hashBackupCode(c, backupPepper)));
      });
      return { backupCodes };
    },

    /** Desactivar el 2FA exige reingresar la contraseña (una sesión robada no basta). */
    async disableMfa(token: string | undefined, password: string) {
      const s = await requireFullSession(token);
      const user = await repo.findUserById(sql, s.user.id);
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        throw new AuthError("invalid_credentials", "Contraseña incorrecta.");
      }
      const cfg = await repo.findMfaConfig(sql, s.user.id);
      if (!cfg) throw new AuthError("mfa_not_active", "El 2FA no está activo.");
      ensureTransition(cfg.status, MfaStatus.NOT_ENROLLED);
      await sql.begin((tx) => repo.deleteMfa(tx, s.user.id));
    },

    async logout(token: string | undefined) {
      if (token) await repo.deleteSessionByTokenHash(sql, hashSessionToken(token));
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
