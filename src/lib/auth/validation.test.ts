import { describe, expect, it } from "vitest";
import { z } from "zod";
import { sessionCookieName } from "../../server/auth/http";
import { sessionCookieNameFor } from "./cookie";
import {
  validateCurrentPassword, validateEmail, validateLogin, validateName, validateNewPassword, validateRegister,
} from "./validation";

describe("validateName", () => {
  it("exige entre 1 y 100 caracteres, sin contar los espacios de los extremos", () => {
    expect(validateName("")).toBe("nameRequired");
    expect(validateName("   ")).toBe("nameRequired");
    expect(validateName("a")).toBeNull();
    expect(validateName("a".repeat(100))).toBeNull();
    expect(validateName("a".repeat(101))).toBe("nameTooLong");
    expect(validateName(`  ${"a".repeat(100)}  `)).toBeNull();
  });
});

describe("validateEmail", () => {
  it("exige un email válido", () => {
    expect(validateEmail("")).toBe("emailRequired");
    expect(validateEmail("  ")).toBe("emailRequired");
    for (const bad of ["ana", "ana@", "@dominio.com", "ana@dominio", "ana@@dominio.com", "ana dominio@x.com", "a..b@x.com"]) {
      expect(validateEmail(bad), bad).toBe("emailInvalid");
    }
    for (const good of ["ana@dominio.com", " ANA@Dominio.COM ", "a.b+c@sub.dominio.org"]) {
      expect(validateEmail(good), good).toBeNull();
    }
  });

  it("coincide con z.email() del backend en una lista de casos", () => {
    const backend = z.string().trim().toLowerCase().pipe(z.email());
    const cases = [
      "ana@dominio.com", "ana@dominio", "ana@", "@x.com", "a..b@x.com", ".a@x.com", "a@x..com", "a@-x.com",
      "a b@x.com", "ñandú@x.com", "a@x.c", "a@x.co", "a+tag@x.io", "a_b@x-y.com", "a@x.com.", "user@localhost",
    ];
    for (const c of cases) expect(validateEmail(c) === null, c).toBe(backend.safeParse(c).success);
  });
});

describe("contraseña", () => {
  it("al registrarse, de 8 a 256 caracteres", () => {
    expect(validateNewPassword("")).toBe("passwordRequired");
    expect(validateNewPassword("a".repeat(7))).toBe("passwordTooShort");
    expect(validateNewPassword("a".repeat(8))).toBeNull();
    expect(validateNewPassword("a".repeat(256))).toBeNull();
    expect(validateNewPassword("a".repeat(257))).toBe("passwordTooLong");
  });
  it("no recorta los espacios (cuentan como en el backend)", () => {
    expect(validateNewPassword("       a")).toBeNull();
    expect(validateNewPassword("        ")).toBeNull();
  });
  it("al ingresar, de 1 a 256 caracteres", () => {
    expect(validateCurrentPassword("")).toBe("passwordRequired");
    expect(validateCurrentPassword("a")).toBeNull();
    expect(validateCurrentPassword("a".repeat(256))).toBeNull();
    expect(validateCurrentPassword("a".repeat(257))).toBe("passwordTooLong");
  });
});

describe("validateRegister y validateLogin", () => {
  it("devuelven un error por campo inválido y nada si todo está bien", () => {
    expect(validateRegister({ name: "", email: "x", password: "123" })).toEqual({
      name: "nameRequired", email: "emailInvalid", password: "passwordTooShort",
    });
    expect(validateRegister({ name: "Ana", email: "ana@dominio.com", password: "12345678" })).toEqual({});
    expect(validateLogin({ email: "", password: "" })).toEqual({ email: "emailRequired", password: "passwordRequired" });
    expect(validateLogin({ email: "ana@dominio.com", password: "x" })).toEqual({});
  });
});

describe("cookie de sesión del proxy", () => {
  it("usa el mismo nombre que el backend, con y sin cookies seguras", () => {
    expect(sessionCookieNameFor(false)).toBe(sessionCookieName(false));
    expect(sessionCookieNameFor(true)).toBe(sessionCookieName(true));
  });
});
