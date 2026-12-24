import { describe, expect, it } from "vitest";
import { translateApiError, type ApiError } from "./auth-errors";
import { en } from "./dictionaries/en";
import { es } from "./dictionaries/es";
import { fill, formatWait } from "./format";

const err = (e: Partial<ApiError> & { code: string }): ApiError => ({ status: 400, ...e });

describe.each([
  ["es", es],
  ["en", en],
])("translateApiError (%s)", (_name, dict) => {
  const errors = dict.errors;

  it("tiene texto para cada código de la API que usan estos flujos", () => {
    // register/login/logout: email_taken, rate_limited, invalid_credentials, unauthenticated, invalid_input,
    // forbidden_origin (assertSameOrigin), payload_too_large e internal (readBody y el envoltorio).
    for (const code of ["email_taken", "invalid_credentials", "unauthenticated", "invalid_input", "forbidden_origin", "payload_too_large", "internal", "network"]) {
      expect(translateApiError(errors, err({ code, message: "RESPALDO" })).message, code).toBe(errors.api[code as keyof typeof errors.api]);
    }
  });

  it("rate_limited dice cuánto esperar a partir de Retry-After", () => {
    const t = translateApiError(errors, err({ code: "rate_limited", status: 429, retryAfterSeconds: 45 }));
    expect(t.message).toContain(formatWait(45, errors.time));
    expect(t.message).not.toContain("{wait}");
  });

  it("rate_limited sin Retry-After usa el texto genérico", () => {
    expect(translateApiError(errors, err({ code: "rate_limited", status: 429 })).message).toBe(errors.api.rate_limited_unknown);
  });

  it("traduce los details de validación por field, no por message", () => {
    const t = translateApiError(
      errors,
      err({
        code: "invalid_input",
        details: [
          { field: "email", message: "Email inválido" },
          { field: "password", message: "La contraseña debe tener al menos 8 caracteres" },
        ],
      }),
    );
    expect(t.message).toBe(errors.api.invalid_input);
    expect(t.fieldErrors).toEqual({ email: errors.field.email, password: errors.field.password });
  });

  it("con un field desconocido y sin campos conocidos, cae en el message del servidor", () => {
    const t = translateApiError(errors, err({ code: "invalid_input", details: [{ field: "otro", message: "Mensaje del servidor" }] }));
    expect(t.message).toBe("Mensaje del servidor");
    expect(t.fieldErrors).toEqual({});
  });

  it("tiene texto para cada código de la demo y del 2FA", () => {
    for (const code of [
      "demo_expired", "demo_restricted", "already_authenticated", "mfa_required", "invalid_code", "code_reused",
      "too_many_attempts", "mfa_already_active", "mfa_not_pending", "mfa_not_active",
    ]) {
      expect(translateApiError(errors, err({ code, message: "RESPALDO" })).message, code).toBe(errors.api[code as keyof typeof errors.api]);
    }
  });

  it("dice cuántos intentos quedan", () => {
    expect(translateApiError(errors, err({ code: "invalid_code", attemptsLeft: 3 })).message).toBe(
      `${errors.api.invalid_code} ${fill(errors.attempts.other, { n: 3 })}`,
    );
    expect(translateApiError(errors, err({ code: "code_reused", attemptsLeft: 1 })).message).toBe(
      `${errors.api.code_reused} ${errors.attempts.one}`,
    );
  });

  it("un código desconocido cae en message y, sin message, en el texto genérico", () => {
    expect(translateApiError(errors, err({ code: "algo_nuevo", message: "Texto del servidor" })).message).toBe("Texto del servidor");
    expect(translateApiError(errors, err({ code: "algo_nuevo" })).message).toBe(errors.api.unknown);
    expect(translateApiError(errors, err({ code: "unknown" })).message).toBe(errors.api.unknown);
  });

  it("un código que coincide con una propiedad heredada de Object no rompe", () => {
    expect(translateApiError(errors, err({ code: "constructor" })).message).toBe(errors.api.unknown);
    expect(translateApiError(errors, err({ code: "toString" })).message).toBe(errors.api.unknown);
  });
});

describe("formatWait", () => {
  const time = es.errors.time;
  it("redondea hacia arriba y pasa a minutos desde 60 s", () => {
    expect(formatWait(0, time)).toBe("1 segundo");
    expect(formatWait(1, time)).toBe("1 segundo");
    expect(formatWait(0.2, time)).toBe("1 segundo");
    expect(formatWait(45, time)).toBe("45 segundos");
    expect(formatWait(59.1, time)).toBe("1 minuto");
    expect(formatWait(60, time)).toBe("1 minuto");
    expect(formatWait(61, time)).toBe("2 minutos");
    expect(formatWait(600, time)).toBe("10 minutos");
  });
});

describe("fill", () => {
  it("reemplaza los marcadores y deja los que no tienen valor", () => {
    expect(fill("Hola, {name} ({n})", { name: "Ana" })).toBe("Hola, Ana ({n})");
    expect(fill("{a}{a}", { a: 1 })).toBe("11");
  });
});
