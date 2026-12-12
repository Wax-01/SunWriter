// Base32 (RFC 4648, alfabeto estándar). Node no lo trae, y es el formato del secreto en otpauth://.
// Portado de github.com/Wax-01/MFA (mobile-authenticator/src/totp.ts) y adaptado a Buffer.

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Codifica sin padding ("="), como lo esperan las apps autenticadoras. */
export function base32Encode(data: Uint8Array): string {
  let out = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of data) {
    buffer = (buffer << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      out += ALPHABET[(buffer >>> bits) & 0x1f];
    }
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 0x1f];
  return out;
}

/** Acepta mayúsculas o minúsculas, espacios, guiones y padding opcional. */
export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, "");
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const ch of clean) {
    const value = ALPHABET.indexOf(ch);
    if (value < 0) throw new Error(`Carácter Base32 inválido: "${ch}"`);
    buffer = ((buffer << 5) | value) & 0xffff; // solo importan los últimos bits pendientes
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >>> bits) & 0xff);
    }
  }
  return Buffer.from(out);
}
