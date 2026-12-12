// Hash de contraseñas con scrypt (memory-hard) de node:crypto: sin dependencias nativas, funciona en Vercel.
// MFA usaba PBKDF2-SHA256 con 200 000 iteraciones; scrypt encarece además la memoria, lo que
// dificulta el ataque con GPU/ASIC. Parámetros: los mínimos que recomienda la guía de OWASP
// (Password Storage Cheat Sheet) para scrypt: N=2^17, r=8, p=1.
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const CURRENT = { N: 2 ** 17, r: 8, p: 1 } as const;
const KEY_LEN = 32;
const SALT_LEN = 16;

function scrypt(password: string, salt: Buffer, params: { N: number; r: number; p: number }): Promise<Buffer> {
  // scrypt usa 128 * N * r bytes; con N=2^17 y r=8 son 128 MiB, sobre el límite por defecto (32 MiB).
  const options: ScryptOptions = { ...params, maxmem: 256 * params.N * params.r };
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, KEY_LEN, options, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

/** NFKC: la misma contraseña escrita con distintas formas Unicode (p. ej. "é" compuesta o no) produce el mismo hash. */
const normalize = (password: string) => password.normalize("NFKC");

/** Formato autodescriptivo: permite subir los parámetros en el futuro sin invalidar hashes viejos. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_LEN);
  const key = await scrypt(normalize(password), salt, CURRENT);
  return `scrypt$${CURRENT.N}$${CURRENT.r}$${CURRENT.p}$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

type Parsed = { N: number; r: number; p: number; salt: Buffer; key: Buffer };

function parse(stored: string): Parsed | null {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return null;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isSafeInteger)) return null;
  return { N, r, p, salt: Buffer.from(parts[4], "base64url"), key: Buffer.from(parts[5], "base64url") };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (!parsed) return false;
  const key = await scrypt(normalize(password), parsed.salt, parsed);
  return key.length === parsed.key.length && timingSafeEqual(key, parsed.key);
}

/** true si el hash se generó con parámetros anteriores: re-hashear tras un login exitoso. */
export function needsRehash(stored: string): boolean {
  const parsed = parse(stored);
  return !parsed || parsed.N !== CURRENT.N || parsed.r !== CURRENT.r || parsed.p !== CURRENT.p;
}

let dummyHash: Promise<string> | null = null;

/**
 * Para un email inexistente se verifica igual contra un hash señuelo: así la respuesta tarda lo mismo
 * y no revela qué emails están registrados (idea tomada de MFA, DUMMY_PASSWORD_HASH).
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  await verifyPassword(password, await dummyHash);
  return false;
}
