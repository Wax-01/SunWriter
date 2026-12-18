// Validación de los formularios de cuenta en el cliente, con las mismas reglas que el backend
// (src/server/auth/http.ts): nombre de 1 a 100, email válido y contraseña de 8 a 256 caracteres.
// Devuelve claves de error; el texto sale del diccionario.
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { AuthField } from "@/i18n/auth-errors";

export type ValidationKey = keyof Dictionary["errors"]["validation"];
export type FieldErrors = Partial<Record<AuthField, ValidationKey>>;

// Misma expresión que usa zod 4 en `z.email()` (la comprueba una prueba contra zod).
const EMAIL = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;

export function validateName(name: string): ValidationKey | null {
  const n = name.trim();
  if (n.length < 1) return "nameRequired";
  return n.length > 100 ? "nameTooLong" : null;
}

export function validateEmail(email: string): ValidationKey | null {
  const e = email.trim();
  if (e.length < 1) return "emailRequired";
  return EMAIL.test(e) ? null : "emailInvalid";
}

/** Registro: contraseña de 8 a 256. No se recorta: los espacios cuentan, como en el backend. */
export function validateNewPassword(password: string): ValidationKey | null {
  if (password.length < 1) return "passwordRequired";
  if (password.length < 8) return "passwordTooShort";
  return password.length > 256 ? "passwordTooLong" : null;
}

/** Ingreso: el backend solo exige de 1 a 256 (una cuenta antigua podría tener otra regla). */
export function validateCurrentPassword(password: string): ValidationKey | null {
  if (password.length < 1) return "passwordRequired";
  return password.length > 256 ? "passwordTooLong" : null;
}

const compact = (e: FieldErrors): FieldErrors =>
  Object.fromEntries(Object.entries(e).filter(([, v]) => v)) as FieldErrors;

export function validateRegister(v: { name: string; email: string; password: string }): FieldErrors {
  return compact({
    name: validateName(v.name) ?? undefined,
    email: validateEmail(v.email) ?? undefined,
    password: validateNewPassword(v.password) ?? undefined,
  });
}

export function validateLogin(v: { email: string; password: string }): FieldErrors {
  return compact({
    email: validateEmail(v.email) ?? undefined,
    password: validateCurrentPassword(v.password) ?? undefined,
  });
}
