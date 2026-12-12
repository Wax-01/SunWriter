import { randomBytes } from "node:crypto";
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, inject, it } from "vitest";
import { base32Decode } from "./base32";
import { parseKeyring } from "./secret-box";
import { AuthError, createAuthService, type AuthService } from "./service";
import { hotp, timeStep } from "./totp";

const sql = postgres(inject("appDbUrl"), { onnotice: () => {} });
const owner = postgres(inject("ownerDbUrl"), { onnotice: () => {} });
afterAll(() => Promise.all([sql.end(), owner.end()]));

const k1 = randomBytes(32).toString("base64");
const keyringV1 = parseKeyring(`v1:${k1}`, "v1");
const pepper = randomBytes(32);

// Reloj controlado: cada código TOTP se genera para un instante conocido.
let clock = Date.now();
beforeEach(() => {
  clock = Date.now();
});
const tick = (seconds = 30) => (clock += seconds * 1000);

function service(overrides: Partial<Parameters<typeof createAuthService>[0]> = {}): AuthService {
  return createAuthService({
    sql, keyring: keyringV1, backupPepper: pepper, now: () => clock, ...overrides,
    // Todas las pruebas registran desde la misma IP: sin esto, el límite real (10/hora) las bloquearía.
    // Las pruebas del límite pasan sus propios valores.
    limits: { registerIp: { max: 10_000, windowSeconds: 3600 }, ...overrides.limits },
  });
}

const codeFor = (secret: string) => hotp(base32Decode(secret), timeStep(clock));

let seq = 0;
const newEmail = () => `autora${++seq}-${Date.now()}@example.com`;
const PASSWORD = "una contraseña larga";
const IP = "203.0.113.10"; // rango reservado para documentación (RFC 5737)

async function expectAuthError(p: Promise<unknown>, code: AuthError["code"]) {
  await expect(p).rejects.toSatisfy((e) => e instanceof AuthError && e.code === code);
}

/** Usuario con 2FA activo; devuelve su secreto y códigos de respaldo. */
async function userWithMfa(auth: AuthService) {
  const email = newEmail();
  const { session } = await auth.register({ email, name: "Autora", password: PASSWORD, ip: IP });
  const { secret } = await auth.startEnrollment(session.token);
  const { backupCodes } = await auth.activateEnrollment(session.token, codeFor(secret));
  tick(); // el código de activación ya se usó; el siguiente login necesita uno nuevo
  return { email, secret, backupCodes };
}

describe("registro y login", () => {
  it("registra y deja una sesión completa con los datos del perfil", async () => {
    const auth = service();
    const email = newEmail();
    const { user, session } = await auth.register({ email, name: "Ana Pérez", password: PASSWORD, ip: IP });
    expect(session.stage).toBe("full");
    const current = await auth.getSession(session.token);
    expect(current?.user).toMatchObject({ id: user.id, email, name: "Ana Pérez" });
  });

  it("no permite dos cuentas con el mismo email", async () => {
    const auth = service();
    const email = newEmail();
    await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    await expectAuthError(auth.register({ email, name: "B", password: PASSWORD, ip: IP }), "email_taken");
  });

  it("contraseña incorrecta y email inexistente dan el mismo error", async () => {
    const auth = service();
    const email = newEmail();
    await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    await expectAuthError(auth.login({ email, password: "otra contraseña", ip: IP }), "invalid_credentials");
    await expectAuthError(auth.login({ email: newEmail(), password: PASSWORD, ip: IP }), "invalid_credentials");
  });

  it("sin 2FA, el login entrega una sesión completa", async () => {
    const auth = service();
    const email = newEmail();
    await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    expect((await auth.login({ email, password: PASSWORD, ip: IP })).session.stage).toBe("full");
  });

  it("en la BD solo se guardan hashes: ni el token ni la contraseña en claro", async () => {
    const auth = service();
    const email = newEmail();
    const { user, session } = await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    const [u] = await owner<{ password_hash: string }[]>`SELECT password_hash FROM sunwriter.users WHERE id = ${user.id}`;
    const tokens = await owner<{ token_hash: string }[]>`SELECT token_hash FROM sunwriter.sessions WHERE user_id = ${user.id}`;
    expect(u.password_hash.startsWith("scrypt$")).toBe(true);
    expect(tokens.map((t) => t.token_hash)).not.toContain(session.token);
  });

  it("cerrar sesión invalida el token", async () => {
    const auth = service();
    const { session } = await auth.register({ email: newEmail(), name: "A", password: PASSWORD, ip: IP });
    await auth.logout(session.token);
    expect(await auth.getSession(session.token)).toBeNull();
  });

  it("una sesión vencida no sirve", async () => {
    const auth = service({ sessionTtlMs: -1000 });
    const { session } = await auth.register({ email: newEmail(), name: "A", password: PASSWORD, ip: IP });
    expect(await auth.getSession(session.token)).toBeNull();
  });
});

describe("2FA: aprovisionamiento", () => {
  it("genera una URI otpauth con el emisor y el email, y activa con el primer código válido", async () => {
    const auth = service();
    const email = newEmail();
    const { user, session } = await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    const { secret, otpauthUri } = await auth.startEnrollment(session.token);
    expect(otpauthUri).toContain(`otpauth://totp/SunWriter%3A${encodeURIComponent(email)}`);
    expect((await auth.mfaStatus(user.id)).status).toBe("PENDING_VERIFICATION");

    await expectAuthError(auth.activateEnrollment(session.token, "000000" === codeFor(secret) ? "111111" : "000000"), "invalid_code");
    const { backupCodes } = await auth.activateEnrollment(session.token, codeFor(secret));
    expect(backupCodes).toHaveLength(8);
    expect(await auth.mfaStatus(user.id)).toEqual({ status: "ACTIVE", backupCodesLeft: 8 });
  });

  it("un QR nunca escaneado no bloquea: se puede regenerar y el login no pide 2FA", async () => {
    const auth = service();
    const email = newEmail();
    const { session } = await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    const first = await auth.startEnrollment(session.token);
    const second = await auth.startEnrollment(session.token);
    expect(second.secret).not.toBe(first.secret);
    expect((await auth.login({ email, password: PASSWORD, ip: IP })).session.stage).toBe("full");
  });

  it("un 2FA activo no se puede re-aprovisionar", async () => {
    const auth = service();
    const { email } = await userWithMfa(auth);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    // Con sesión mfa_pending ni siquiera se llega: falta el segundo factor.
    await expectAuthError(auth.startEnrollment(pending.session.token), "mfa_required");
  });

  it("el secreto TOTP queda cifrado y atado al usuario; los códigos de respaldo, hasheados", async () => {
    const auth = service();
    const { email, secret, backupCodes } = await userWithMfa(auth);
    const [row] = await owner<{ sealed: string; hashes: string[] }[]>`
      SELECT m.totp_secret_sealed AS sealed, array_agg(b.code_hash) AS hashes
      FROM sunwriter.users u
      JOIN sunwriter.mfa_configs m ON m.user_id = u.id
      JOIN sunwriter.backup_codes b ON b.user_id = u.id
      WHERE u.email = ${email} GROUP BY m.totp_secret_sealed`;
    expect(row.sealed.startsWith("v1.")).toBe(true);
    expect(row.sealed).not.toContain(secret);
    for (const code of backupCodes) expect(row.hashes.join()).not.toContain(code.replace("-", ""));
  });
});

describe("2FA: login en dos pasos (step-up)", () => {
  it("con 2FA activo, la contraseña solo da una sesión intermedia; el código la canjea por otra nueva", async () => {
    const auth = service();
    const { email, secret } = await userWithMfa(auth);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    expect(pending.session.stage).toBe("mfa_pending");

    const full = await auth.verifySecondFactor(pending.session.token, "totp", codeFor(secret));
    expect(full.stage).toBe("full");
    expect(full.token).not.toBe(pending.session.token); // rotación: evita fijación de sesión
    expect(await auth.getSession(pending.session.token)).toBeNull();
    expect((await auth.getSession(full.token))?.stage).toBe("full");
  });

  it("anti-replay: el mismo código no sirve dos veces, ni en otra sesión", async () => {
    const auth = service();
    const { email, secret } = await userWithMfa(auth);
    const code = codeFor(secret);
    const first = await auth.login({ email, password: PASSWORD, ip: IP });
    await auth.verifySecondFactor(first.session.token, "totp", code);
    const second = await auth.login({ email, password: PASSWORD, ip: IP });
    await expectAuthError(auth.verifySecondFactor(second.session.token, "totp", code), "code_reused");
  });

  it("el código usado para activar el 2FA no sirve para iniciar sesión", async () => {
    const auth = service();
    const email = newEmail();
    const { session } = await auth.register({ email, name: "A", password: PASSWORD, ip: IP });
    const { secret } = await auth.startEnrollment(session.token);
    const code = codeFor(secret);
    await auth.activateEnrollment(session.token, code);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    await expectAuthError(auth.verifySecondFactor(pending.session.token, "totp", code), "code_reused");
  });

  it("un código de respaldo sirve una sola vez", async () => {
    const auth = service();
    const { email, backupCodes } = await userWithMfa(auth);
    const a = await auth.login({ email, password: PASSWORD, ip: IP });
    expect((await auth.verifySecondFactor(a.session.token, "backup", backupCodes[0].toLowerCase())).stage).toBe("full");
    const b = await auth.login({ email, password: PASSWORD, ip: IP });
    await expectAuthError(auth.verifySecondFactor(b.session.token, "backup", backupCodes[0]), "invalid_code");
  });

  it("tras 5 intentos fallidos la sesión intermedia se invalida", async () => {
    const auth = service();
    const { email, secret } = await userWithMfa(auth);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    const valid = new Set([-1, 0, 1].map((w) => hotp(base32Decode(secret), timeStep(clock) + w)));
    const wrong = ["000000", "111111", "222222", "333333"].find((c) => !valid.has(c))!;
    for (let i = 0; i < 4; i++) {
      await expectAuthError(auth.verifySecondFactor(pending.session.token, "totp", wrong), "invalid_code");
    }
    await expectAuthError(auth.verifySecondFactor(pending.session.token, "totp", wrong), "too_many_attempts");
    // Ni siquiera el código correcto sirve ya: hay que volver a ingresar la contraseña.
    await expectAuthError(auth.verifySecondFactor(pending.session.token, "totp", codeFor(secret)), "unauthenticated");
  });

  it("una sesión intermedia no da acceso a acciones que exigen sesión completa", async () => {
    const auth = service();
    const { email } = await userWithMfa(auth);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    await expectAuthError(auth.disableMfa(pending.session.token, PASSWORD), "mfa_required");
  });
});

describe("2FA: desactivar y rotación de llaves", () => {
  it("desactivar exige la contraseña; después el login ya no pide 2FA", async () => {
    const auth = service();
    const { email, secret } = await userWithMfa(auth);
    const pending = await auth.login({ email, password: PASSWORD, ip: IP });
    const full = await auth.verifySecondFactor(pending.session.token, "totp", codeFor(secret));
    await expectAuthError(auth.disableMfa(full.token, "incorrecta"), "invalid_credentials");
    await auth.disableMfa(full.token, PASSWORD);
    expect((await auth.login({ email, password: PASSWORD, ip: IP })).session.stage).toBe("full");
  });

  it("con una llave nueva, el secreto cifrado con la anterior se lee y se re-cifra al usarlo", async () => {
    const { email, secret } = await userWithMfa(service());
    const rotated = service({ keyring: parseKeyring(`v1:${k1},v2:${randomBytes(32).toString("base64")}`, "v2") });
    const pending = await rotated.login({ email, password: PASSWORD, ip: IP });
    await rotated.verifySecondFactor(pending.session.token, "totp", codeFor(secret));
    const [row] = await owner<{ sealed: string }[]>`
      SELECT m.totp_secret_sealed AS sealed FROM sunwriter.mfa_configs m
      JOIN sunwriter.users u ON u.id = m.user_id WHERE u.email = ${email}`;
    expect(row.sealed.startsWith("v2.")).toBe(true);
  });
});

describe("límite de intentos", () => {
  let ipSeq = 0;
  const freshIp = () => `198.51.100.${++ipSeq}`; // RFC 5737; una IP distinta por prueba

  it("tras N fallos de la misma IP + email, bloquea incluso la contraseña correcta; otra IP sigue pudiendo", async () => {
    const auth = service({ limits: { loginIpEmail: { max: 3, windowSeconds: 900 } } });
    const email = newEmail();
    const ip = freshIp();
    await auth.register({ email, name: "A", password: PASSWORD, ip });
    for (let i = 0; i < 3; i++) {
      await expectAuthError(auth.login({ email, password: "mala", ip }), "invalid_credentials");
    }
    await expect(auth.login({ email, password: PASSWORD, ip })).rejects.toSatisfy(
      (e) => e instanceof AuthError && e.code === "rate_limited" && Number(e.details?.retryAfterSeconds) > 0,
    );
    expect((await auth.login({ email, password: PASSWORD, ip: freshIp() })).session.stage).toBe("full");
  });

  it("los logins correctos no consumen el límite", async () => {
    const auth = service({ limits: { loginIpEmail: { max: 2, windowSeconds: 900 } } });
    const email = newEmail();
    const ip = freshIp();
    await auth.register({ email, name: "A", password: PASSWORD, ip });
    for (let i = 0; i < 4; i++) await auth.login({ email, password: PASSWORD, ip });
  });

  it("una IP que prueba muchas cuentas queda limitada", async () => {
    const auth = service({ limits: { loginIp: { max: 3, windowSeconds: 900 } } });
    const ip = freshIp();
    for (let i = 0; i < 3; i++) {
      await expectAuthError(auth.login({ email: newEmail(), password: "x", ip }), "invalid_credentials");
    }
    await expectAuthError(auth.login({ email: newEmail(), password: "x", ip }), "rate_limited");
  });

  it("2FA: los fallos se suman por usuario aunque vuelva a iniciar sesión", async () => {
    const auth = service({ limits: { mfaUser: { max: 3, windowSeconds: 900 } } });
    const { email, secret } = await userWithMfa(auth);
    const valid = new Set([-1, 0, 1].map((w) => hotp(base32Decode(secret), timeStep(clock) + w)));
    const wrong = ["000000", "111111", "222222", "333333"].find((c) => !valid.has(c))!;
    const ip = freshIp();

    const a = await auth.login({ email, password: PASSWORD, ip });
    await expectAuthError(auth.verifySecondFactor(a.session.token, "totp", wrong), "invalid_code");
    await expectAuthError(auth.verifySecondFactor(a.session.token, "totp", wrong), "invalid_code");
    const b = await auth.login({ email, password: PASSWORD, ip }); // sesión nueva: antes daba 5 intentos más
    await expectAuthError(auth.verifySecondFactor(b.session.token, "totp", wrong), "invalid_code");
    await expectAuthError(auth.verifySecondFactor(b.session.token, "totp", codeFor(secret)), "rate_limited");
  });

  it("limita los registros por IP", async () => {
    const auth = service({ limits: { registerIp: { max: 2, windowSeconds: 3600 } } });
    const ip = freshIp();
    await auth.register({ email: newEmail(), name: "A", password: PASSWORD, ip });
    await auth.register({ email: newEmail(), name: "B", password: PASSWORD, ip });
    await expectAuthError(auth.register({ email: newEmail(), name: "C", password: PASSWORD, ip }), "rate_limited");
  });
});
