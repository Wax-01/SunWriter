// Cifrado en reposo del secreto TOTP con AES-256-GCM (cifrado autenticado).
// No se puede hashear: el servidor necesita el secreto original como llave del HMAC.
// Reemplaza a Fernet del proyecto MFA y agrega dos cosas:
//  - Identificador de llave (kid) en el texto cifrado: permite rotar llaves sin romper lo ya cifrado.
//  - AAD (datos asociados) = id del usuario: un secreto copiado a la fila de otro usuario no descifra.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export type Keyring = { current: string; keys: ReadonlyMap<string, Buffer> };

const KID_RE = /^[a-z0-9]+$/;

/** Formato de entorno: "v1:<base64 de 32 bytes>,v2:<...>"; current indica con cuál se cifra. */
export function parseKeyring(spec: string, current: string): Keyring {
  const keys = new Map<string, Buffer>();
  for (const entry of spec.split(",").map((s) => s.trim()).filter(Boolean)) {
    const sep = entry.indexOf(":");
    const kid = entry.slice(0, sep);
    const key = Buffer.from(entry.slice(sep + 1), "base64");
    if (sep < 1 || !KID_RE.test(kid)) throw new Error(`Identificador de llave inválido en "${kid}"`);
    if (key.length !== 32) throw new Error(`La llave "${kid}" debe tener 32 bytes (AES-256)`);
    keys.set(kid, key);
  }
  if (!keys.has(current)) throw new Error(`La llave actual "${current}" no está en el keyring`);
  return { current, keys };
}

/** Resultado: "<kid>.<iv>.<ciphertext>.<tag>" en base64url. */
export function seal(plaintext: string, aad: string, keyring: Keyring): string {
  const key = keyring.keys.get(keyring.current)!;
  const iv = randomBytes(12); // 96 bits, el tamaño recomendado para GCM; nunca se repite con la misma llave
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return [keyring.current, iv, ct, cipher.getAuthTag()]
    .map((p) => (typeof p === "string" ? p : p.toString("base64url")))
    .join(".");
}

export function open(sealed: string, aad: string, keyring: Keyring): string {
  const [kid, iv, ct, tag] = sealed.split(".");
  const key = keyring.keys.get(kid);
  if (!key || !iv || !ct || !tag) throw new Error("Secreto cifrado ilegible o llave desconocida");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  // final() lanza si el texto, el tag o el AAD fueron alterados.
  return Buffer.concat([decipher.update(Buffer.from(ct, "base64url")), decipher.final()]).toString("utf8");
}

/** true si se cifró con una llave que ya no es la actual: volver a cifrar tras usarlo. */
export function needsReseal(sealed: string, keyring: Keyring): boolean {
  return sealed.split(".")[0] !== keyring.current;
}
