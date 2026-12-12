// Códigos de respaldo de un solo uso. Portado de github.com/Wax-01/MFA (security.py).
import { createHmac, randomInt } from "node:crypto";

// Sin 0/O ni 1/I para evitar confusiones al copiarlos a mano. 32 símbolos × 8 caracteres = 40 bits.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const BACKUP_CODE_COUNT = 8;

export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  return Array.from({ length: count }, () => {
    // randomInt es uniforme (sin el sesgo de usar "% ALPHABET.length").
    const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  });
}

export function normalizeBackupCode(input: string): string {
  return input.replace(/[\s-]/g, "").toUpperCase();
}

/**
 * HMAC-SHA256 con un pepper que vive fuera de la BD. 40 bits se rompen por fuerza bruta en horas
 * con un SHA-256 simple; sin el pepper, una BD filtrada no permite ese ataque offline.
 */
export function hashBackupCode(code: string, pepper: Buffer): string {
  return createHmac("sha256", pepper).update(normalizeBackupCode(code)).digest("hex");
}
