import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { needsReseal, open, parseKeyring, seal } from "./secret-box";

const k1 = randomBytes(32).toString("base64");
const k2 = randomBytes(32).toString("base64");
const ring = parseKeyring(`v1:${k1}`, "v1");

describe("secret-box (AES-256-GCM)", () => {
  it("cifra y descifra", () => {
    const sealed = seal("JBSWY3DPEHPK3PXP", "user-1", ring);
    expect(sealed.startsWith("v1.")).toBe(true);
    expect(sealed).not.toContain("JBSWY3DPEHPK3PXP");
    expect(open(sealed, "user-1", ring)).toBe("JBSWY3DPEHPK3PXP");
  });

  it("usa un IV distinto cada vez", () => {
    expect(seal("x", "u", ring)).not.toBe(seal("x", "u", ring));
  });

  it("no descifra con otro AAD: un secreto copiado a otro usuario es inútil", () => {
    const sealed = seal("JBSWY3DPEHPK3PXP", "user-1", ring);
    expect(() => open(sealed, "user-2", ring)).toThrow();
  });

  it("detecta manipulación del texto cifrado", () => {
    const [kid, iv, ct, tag] = seal("JBSWY3DPEHPK3PXP", "user-1", ring).split(".");
    const flipped = Buffer.from(ct, "base64url");
    flipped[0] ^= 1;
    expect(() => open([kid, iv, flipped.toString("base64url"), tag].join("."), "user-1", ring)).toThrow();
  });

  it("rotación: con v2 como actual, lo cifrado con v1 se sigue leyendo y se marca para re-cifrar", () => {
    const old = seal("secreto", "user-1", ring);
    const rotated = parseKeyring(`v1:${k1},v2:${k2}`, "v2");
    expect(open(old, "user-1", rotated)).toBe("secreto");
    expect(needsReseal(old, rotated)).toBe(true);
    const fresh = seal("secreto", "user-1", rotated);
    expect(needsReseal(fresh, rotated)).toBe(false);
    expect(() => open(fresh, "user-1", ring)).toThrow(/llave desconocida/);
  });

  it("valida el keyring", () => {
    expect(() => parseKeyring(`v1:${randomBytes(16).toString("base64")}`, "v1")).toThrow(/32 bytes/);
    expect(() => parseKeyring(`v1:${k1}`, "v2")).toThrow(/no está/);
    expect(() => parseKeyring(`V-1:${k1}`, "V-1")).toThrow(/inválido/);
  });
});
