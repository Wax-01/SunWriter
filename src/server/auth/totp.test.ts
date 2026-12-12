import { describe, expect, it } from "vitest";
import { base32Decode, base32Encode } from "./base32";
import { generateTotpSecret, hotp, otpauthUri, timeStep, verifyTotp } from "./totp";

// Semilla de los vectores de prueba de RFC 4226 (Apéndice D) y RFC 6238 (Apéndice B), para SHA-1.
const RFC_KEY = Buffer.from("12345678901234567890", "ascii");
const RFC_SECRET_B32 = base32Encode(RFC_KEY);

describe("base32 (RFC 4648, sección 10)", () => {
  const vectors: [string, string][] = [
    ["", ""], ["f", "MY"], ["fo", "MZXQ"], ["foo", "MZXW6"],
    ["foob", "MZXW6YQ"], ["fooba", "MZXW6YTB"], ["foobar", "MZXW6YTBOI"],
  ];
  it.each(vectors)("codifica %j", (plain, encoded) => {
    expect(base32Encode(Buffer.from(plain))).toBe(encoded);
  });
  it.each(vectors)("decodifica %j (con y sin padding)", (plain, encoded) => {
    expect(base32Decode(encoded).toString()).toBe(plain);
    expect(base32Decode(encoded.toLowerCase().padEnd(Math.ceil(encoded.length / 8) * 8, "=")).toString()).toBe(plain);
  });
  it("rechaza caracteres fuera del alfabeto", () => {
    expect(() => base32Decode("MZ1W")).toThrow(/inválido/);
  });
});

describe("HOTP (RFC 4226, Apéndice D)", () => {
  const expected = ["755224", "287082", "359152", "969429", "338314", "254676", "287922", "162583", "399871", "520489"];
  it.each(expected.map((code, counter) => [counter, code]))("contador %i -> %s", (counter, code) => {
    expect(hotp(RFC_KEY, counter)).toBe(code);
  });
});

describe("TOTP (RFC 6238, Apéndice B, SHA-1, 8 dígitos)", () => {
  const vectors: [number, string][] = [
    [59, "94287082"], [1111111109, "07081804"], [1111111111, "14050471"],
    [1234567890, "89005924"], [2000000000, "69279037"], [20000000000, "65353130"],
  ];
  it.each(vectors)("t=%i -> %s", (seconds, code) => {
    expect(hotp(RFC_KEY, timeStep(seconds * 1000), 8)).toBe(code);
  });
});

describe("verifyTotp", () => {
  const now = 1_700_000_000_000;
  const step = timeStep(now);
  const codeAt = (s: number) => hotp(RFC_KEY, s);

  it("acepta la ventana actual y la informa", () => {
    expect(verifyTotp(RFC_SECRET_B32, codeAt(step), now)).toEqual({ step, window: 0 });
  });
  it("tolera ±1 ventana (reloj desfasado) y devuelve el step real, para el anti-replay", () => {
    expect(verifyTotp(RFC_SECRET_B32, codeAt(step - 1), now)).toEqual({ step: step - 1, window: -1 });
    expect(verifyTotp(RFC_SECRET_B32, codeAt(step + 1), now)).toEqual({ step: step + 1, window: 1 });
  });
  it("rechaza códigos fuera de ±1 ventana", () => {
    expect(verifyTotp(RFC_SECRET_B32, codeAt(step - 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET_B32, codeAt(step + 2), now)).toBeNull();
  });
  it("rechaza formatos inválidos sin lanzar", () => {
    for (const bad of ["", "12345", "1234567", "abcdef", "12 34 5a"]) {
      expect(verifyTotp(RFC_SECRET_B32, bad, now)).toBeNull();
    }
  });
  it("ignora espacios (\"123 456\")", () => {
    const c = codeAt(step);
    expect(verifyTotp(RFC_SECRET_B32, `${c.slice(0, 3)} ${c.slice(3)}`, now)).not.toBeNull();
  });
});

describe("secretos y URI", () => {
  it("genera secretos de 160 bits distintos", () => {
    const a = generateTotpSecret();
    expect(base32Decode(a)).toHaveLength(20);
    expect(generateTotpSecret()).not.toBe(a);
  });
  it("construye una URI otpauth:// estándar", () => {
    const uri = otpauthUri({ secret: "JBSWY3DPEHPK3PXP", account: "ana@example.com", issuer: "SunWriter" });
    expect(uri).toBe(
      "otpauth://totp/SunWriter%3Aana%40example.com?secret=JBSWY3DPEHPK3PXP&issuer=SunWriter&algorithm=SHA1&digits=6&period=30",
    );
  });
});
