// Variables de entorno validadas. Se leen al primer uso (no al importar), para que `next build`
// no falle por variables que solo existen en tiempo de ejecución.
import "server-only";
import { z } from "zod";
import { parseKeyring, type Keyring } from "./auth/secret-box";

const required = (name: string, hint = "") => z.string({ error: `Falta ${name}${hint}` }).min(1, `Falta ${name}${hint}`);

const schema = z.object({
  DATABASE_URL: required("DATABASE_URL"),
  TOTP_KEYS: required("TOTP_KEYS", " (npm run setup:env la genera)"),
  TOTP_KEY_CURRENT: required("TOTP_KEY_CURRENT", " (npm run setup:env la genera)"),
  BACKUP_CODE_PEPPER: required("BACKUP_CODE_PEPPER", " (npm run setup:env la genera)"),
  TOTP_ISSUER: z.string().default("SunWriter"),
});

export type Env = {
  databaseUrl: string;
  totpKeyring: Keyring;
  backupPepper: Buffer;
  totpIssuer: string;
  secureCookies: boolean;
  /** En Vercel (VERCEL=1) las cabeceras x-real-ip / x-forwarded-for las fija la plataforma. */
  trustProxyHeaders: boolean;
};

let cached: Env | undefined;

export function getEnv(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Configuración inválida:\n${parsed.error.issues.map((i) => `- ${i.message}`).join("\n")}`);
  }
  const e = parsed.data;
  const backupPepper = Buffer.from(e.BACKUP_CODE_PEPPER, "base64");
  if (backupPepper.length < 32) throw new Error("BACKUP_CODE_PEPPER debe tener al menos 32 bytes en base64");
  cached = {
    databaseUrl: e.DATABASE_URL,
    totpKeyring: parseKeyring(e.TOTP_KEYS, e.TOTP_KEY_CURRENT),
    backupPepper,
    totpIssuer: e.TOTP_ISSUER,
    secureCookies: process.env.NODE_ENV === "production",
    trustProxyHeaders: process.env.VERCEL === "1",
  };
  return cached;
}

/** Mínimo de CRON_SECRET; `npm run setup:env` genera 43 caracteres. */
const CRON_SECRET_MIN = 32;

/**
 * Secreto de la ruta de mantenimiento, o null si falta o es demasiado corto. Va aparte de getEnv() a
 * propósito: solo lo necesita esa ruta, y el resto de la app debe arrancar sin él.
 */
export function getCronSecret(): string | null {
  const secret = process.env.CRON_SECRET?.trim() ?? "";
  return secret.length >= CRON_SECRET_MIN ? secret : null;
}
