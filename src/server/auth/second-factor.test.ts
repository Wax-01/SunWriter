import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateBackupCodes, hashBackupCode, normalizeBackupCode } from "./backup-codes";
import { ensureTransition, MfaStateError, requiresSecondFactor } from "./mfa-state";
import { backupCodeStrategy, totpStrategy } from "./second-factor";
import { base32Decode } from "./base32";
import { generateTotpSecret, hotp, timeStep } from "./totp";

/** Simula el UPDATE ... WHERE last_used_step < $step: compara y escribe sin ceder el hilo. */
function fakeStepStore() {
  const last = new Map<string, number>();
  return {
    async markStepUsed(userId: string, step: number) {
      const prev = last.get(userId);
      if (prev !== undefined && prev >= step) return false;
      last.set(userId, step);
      return true;
    },
  };
}

describe("estrategia TOTP con anti-replay", () => {
  const now = 1_700_000_000_000;
  const secret = "JBSWY3DPEHPK3PXP"; // fijo: pruebas deterministas
  const ctx = { userId: "u1", totpSecret: secret };
  const code = hotp(base32Decode(secret), timeStep(now));

  it("acepta un código válido una sola vez", async () => {
    const strategy = totpStrategy({ ...fakeStepStore(), now: () => now });
    expect(await strategy.verify(ctx, code)).toMatchObject({ ok: true });
    expect(await strategy.verify(ctx, code)).toEqual({ ok: false, reason: "replay" });
  });

  it("dos peticiones simultáneas con el mismo código: solo una entra", async () => {
    const strategy = totpStrategy({ ...fakeStepStore(), now: () => now });
    const results = await Promise.all([strategy.verify(ctx, code), strategy.verify(ctx, code)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
  });

  it("tras usar el código de C, rechaza el de C-1 aunque siga siendo válido matemáticamente", async () => {
    const strategy = totpStrategy({ ...fakeStepStore(), now: () => now });
    await strategy.verify(ctx, code);
    const previous = hotp(base32Decode(secret), timeStep(now) - 1);
    expect(await strategy.verify(ctx, previous)).toEqual({ ok: false, reason: "replay" });
  });

  it("el anti-replay es por usuario", async () => {
    const store = fakeStepStore();
    const strategy = totpStrategy({ ...store, now: () => now });
    await strategy.verify(ctx, code);
    const other = generateTotpSecret();
    const otherCode = hotp(base32Decode(other), timeStep(now));
    expect(await strategy.verify({ userId: "u2", totpSecret: other }, otherCode)).toMatchObject({ ok: true });
  });

  it("un código incorrecto no consume el step", async () => {
    const strategy = totpStrategy({ ...fakeStepStore(), now: () => now });
    const valid = [-1, 0, 1].map((w) => hotp(base32Decode(secret), timeStep(now) + w));
    const wrong = ["000000", "111111", "222222", "333333"].find((c) => !valid.includes(c))!;
    expect(await strategy.verify(ctx, wrong)).toEqual({ ok: false, reason: "invalid" });
    expect(await strategy.verify(ctx, code)).toMatchObject({ ok: true });
  });
});

describe("códigos de respaldo", () => {
  const pepper = randomBytes(32);

  it("genera 8 códigos XXXX-XXXX, sin caracteres ambiguos y distintos entre sí", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(8);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(new Set(codes).size).toBe(8);
  });

  it("normaliza lo que escribe el usuario antes de hashear", () => {
    expect(normalizeBackupCode(" abcd-ef23 ")).toBe("ABCDEF23");
    expect(hashBackupCode("abcd ef23", pepper)).toBe(hashBackupCode("ABCD-EF23", pepper));
  });

  it("el hash depende del pepper", () => {
    expect(hashBackupCode("ABCD-EF23", pepper)).not.toBe(hashBackupCode("ABCD-EF23", randomBytes(32)));
  });

  it("la estrategia consume cada código una sola vez", async () => {
    const [code] = generateBackupCodes(1);
    const unused = new Set([hashBackupCode(code, pepper)]);
    const strategy = backupCodeStrategy({
      pepper,
      consumeBackupCode: async (_u, hash) => unused.delete(hash),
    });
    const ctx = { userId: "u1", totpSecret: "" };
    expect(await strategy.verify(ctx, code.toLowerCase())).toMatchObject({ ok: true });
    expect(await strategy.verify(ctx, code)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("máquina de estados del 2FA", () => {
  it("permite el flujo normal y desactivar (2FA opcional)", () => {
    expect(() => ensureTransition("NOT_ENROLLED", "PENDING_VERIFICATION")).not.toThrow();
    expect(() => ensureTransition("PENDING_VERIFICATION", "PENDING_VERIFICATION")).not.toThrow();
    expect(() => ensureTransition("PENDING_VERIFICATION", "ACTIVE")).not.toThrow();
    expect(() => ensureTransition("ACTIVE", "NOT_ENROLLED")).not.toThrow();
  });

  it("impide re-aprovisionar un 2FA activo o activarlo sin verificar", () => {
    expect(() => ensureTransition("ACTIVE", "PENDING_VERIFICATION")).toThrow(MfaStateError);
    expect(() => ensureTransition("NOT_ENROLLED", "ACTIVE")).toThrow(MfaStateError);
  });

  it("solo ACTIVE exige segundo factor al iniciar sesión", () => {
    expect(requiresSecondFactor("ACTIVE")).toBe(true);
    expect(requiresSecondFactor("PENDING_VERIFICATION")).toBe(false);
    expect(requiresSecondFactor("NOT_ENROLLED")).toBe(false);
  });
});
