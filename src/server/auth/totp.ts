// TOTP (RFC 6238) sobre HOTP (RFC 4226).
// Lógica portada de github.com/Wax-01/MFA (backend-prefect/app/totp.py y strategies.py).
// En el servidor se usa el HMAC-SHA1 de node:crypto; la implementación de SHA-1 desde cero
// vive en el proyecto MFA (app móvil), donde no hay node:crypto.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { base32Decode, base32Encode } from "./base32";

export const TOTP_PERIOD_S = 30;
export const TOTP_DIGITS = 6;

/**
 * Ventanas aceptadas: C primero (reloj sincronizado), luego C-1 y C+1 para tolerar ~30 s de desfase.
 * Aceptar más ventanas amplía el margen para adivinar un código.
 */
const WINDOWS = [0, -1, 1] as const;
export type TotpWindow = (typeof WINDOWS)[number];

export function hotp(key: Uint8Array, counter: number, digits = TOTP_DIGITS): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter)); // contador de 8 bytes big-endian
  const digest = createHmac("sha1", key).update(msg).digest();
  // Truncamiento dinámico: el nibble bajo del último byte indica dónde leer 4 bytes.
  const offset = digest[digest.length - 1] & 0x0f;
  const binary = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(binary % 10 ** digits).padStart(digits, "0");
}

export function timeStep(nowMs: number = Date.now()): number {
  return Math.floor(nowMs / 1000 / TOTP_PERIOD_S);
}

/** 160 bits aleatorios (tamaño recomendado para HMAC-SHA1), en Base32 sin padding. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export type TotpMatch = { step: number; window: TotpWindow };

/**
 * Devuelve el time-step que coincidió, o null. El step se usa para el anti-replay:
 * quien llama debe aceptar el código solo si step > último step usado (de forma atómica en BD).
 */
export function verifyTotp(secretBase32: string, code: string, nowMs: number = Date.now()): TotpMatch | null {
  const normalized = code.replace(/\s/g, "");
  if (!/^\d+$/.test(normalized) || normalized.length !== TOTP_DIGITS) return null;
  const key = base32Decode(secretBase32);
  const current = timeStep(nowMs);
  const given = Buffer.from(normalized);
  for (const window of WINDOWS) {
    const step = current + window;
    // Comparación en tiempo constante: no filtra cuántos dígitos coinciden.
    if (timingSafeEqual(Buffer.from(hotp(key, step)), given)) return { step, window };
  }
  return null;
}

export function otpauthUri(params: { secret: string; account: string; issuer: string }): string {
  const label = encodeURIComponent(`${params.issuer}:${params.account}`);
  const query = new URLSearchParams({
    secret: params.secret,
    issuer: params.issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_S),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}
