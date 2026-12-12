// Tokens de sesión opacos. En la cookie va el token; en la BD solo su SHA-256.
// Si la tabla sessions se filtra, los hashes no sirven para suplantar a nadie.
// SHA-256 sin sal basta aquí (a diferencia de las contraseñas): el token tiene 256 bits aleatorios,
// así que no hay diccionario ni fuerza bruta posible.
import { createHash, randomBytes } from "node:crypto";

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newSessionToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashSessionToken(token) };
}
