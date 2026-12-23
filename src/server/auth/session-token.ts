// Tokens de sesión opacos. En la cookie va el token; en la BD solo su SHA-256.
// Si la tabla sessions se filtra, los hashes no sirven para suplantar a nadie.
// SHA-256 sin sal basta aquí (a diferencia de las contraseñas): el token tiene 256 bits aleatorios,
// así que no hay diccionario ni fuerza bruta posible.
import { createHash, randomBytes } from "node:crypto";

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

// Las sesiones de demo llevan un prefijo para poder responder "tu demo venció" cuando la sesión ya no
// existe en la BD (ADR 0009). No concede nada: falsificarlo solo cambia el mensaje de un 401.
const DEMO_PREFIX = "demo_";
// 32 bytes en base64url son 43 caracteres: el largo distingue el prefijo de un token normal que empiece igual.
const DEMO_TOKEN_RE = /^demo_[A-Za-z0-9_-]{43}$/;

export function isDemoToken(token: string | undefined): boolean {
  return token !== undefined && DEMO_TOKEN_RE.test(token);
}

export function newSessionToken({ demo = false } = {}): { token: string; tokenHash: string } {
  const token = (demo ? DEMO_PREFIX : "") + randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}
