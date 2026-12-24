// Máquina de estados del ingreso: contraseña → segundo paso (solo con 2FA) → dentro. Sin efectos.
import type { ApiError } from "@/i18n/auth-errors";

export type SecondFactorMethod = "totp" | "backup";

export type LoginState = {
  step: "password" | "second_factor" | "done";
  method: SecondFactorMethod;
  /** El último rechazo; en `password` tras el segundo paso, explica por qué se volvió. */
  error: ApiError | null;
};

export type LoginEvent =
  | { type: "password_accepted"; stage: "full" | "mfa_pending" }
  | { type: "password_rejected"; error: ApiError }
  | { type: "method_changed"; method: SecondFactorMethod }
  | { type: "code_accepted" }
  | { type: "code_rejected"; error: ApiError }
  /** La sesión intermedia ya se cerró. */
  | { type: "cancelled" }
  /** Para que la página conservada no guarde nada. */
  | { type: "reset" };

/** Con estos la sesión intermedia ya no sirve: hay que volver a la contraseña. */
const RESTART = ["too_many_attempts", "unauthenticated", "demo_expired", "mfa_not_pending"];

export const initialLoginState = (mfaPending = false): LoginState => ({
  step: mfaPending ? "second_factor" : "password",
  method: "totp",
  error: null,
});

export function loginReducer(state: LoginState, event: LoginEvent): LoginState {
  if (event.type === "reset") return initialLoginState();
  if (state.step === "password") {
    if (event.type === "password_accepted") {
      return { ...initialLoginState(event.stage === "mfa_pending"), step: event.stage === "full" ? "done" : "second_factor" };
    }
    if (event.type === "password_rejected") return { ...state, error: event.error };
    return state;
  }
  if (state.step === "second_factor") {
    if (event.type === "method_changed") return { ...state, method: event.method, error: null };
    if (event.type === "code_accepted") return { ...state, step: "done", error: null };
    if (event.type === "cancelled") return initialLoginState();
    if (event.type === "code_rejected") {
      return RESTART.includes(event.error.code)
        ? { ...initialLoginState(), error: event.error }
        : { ...state, error: event.error };
    }
  }
  return state;
}
