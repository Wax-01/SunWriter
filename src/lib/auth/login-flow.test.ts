import { describe, expect, it } from "vitest";
import { initialLoginState, loginReducer, type LoginEvent, type LoginState } from "./login-flow";

const error = (code: string) => ({ status: 401, code });
const run = (events: LoginEvent[], from: LoginState = initialLoginState()) => events.reduce(loginReducer, from);
const second = initialLoginState(true);

describe("loginReducer", () => {
  it("sin 2FA, la contraseña basta", () => {
    expect(run([{ type: "password_accepted", stage: "full" }]).step).toBe("done");
  });

  it("con 2FA pasa al segundo paso y con el código entra", () => {
    const pending = run([{ type: "password_accepted", stage: "mfa_pending" }]);
    expect(pending).toEqual({ step: "second_factor", method: "totp", error: null });
    expect(run([{ type: "code_accepted" }], pending).step).toBe("done");
  });

  it("una contraseña rechazada se queda con su error", () => {
    expect(run([{ type: "password_rejected", error: error("invalid_credentials") }])).toEqual({
      step: "password", method: "totp", error: error("invalid_credentials"),
    });
  });

  it("recargar empieza en el segundo paso", () => {
    expect(second.step).toBe("second_factor");
  });

  it.each(["invalid_code", "code_reused", "rate_limited", "network", "internal", "unknown"])(
    "%s se queda en el segundo paso",
    (code) => {
      const state = run([{ type: "code_rejected", error: error(code) }], second);
      expect(state).toMatchObject({ step: "second_factor", error: { code } });
    },
  );

  it.each(["too_many_attempts", "unauthenticated", "demo_expired", "mfa_not_pending"])(
    "%s vuelve a la contraseña y lo explica",
    (code) => {
      expect(run([{ type: "code_rejected", error: error(code) }], second)).toMatchObject({ step: "password", error: { code } });
    },
  );

  it("cambiar de método borra el error y conserva el método", () => {
    const state = run(
      [{ type: "code_rejected", error: error("invalid_code") }, { type: "method_changed", method: "backup" }],
      second,
    );
    expect(state).toEqual({ step: "second_factor", method: "backup", error: null });
  });

  it("cancelar vuelve al comienzo", () => {
    expect(run([{ type: "cancelled" }], second)).toEqual(initialLoginState());
  });

  it("reset vuelve al comienzo desde cualquier paso", () => {
    expect(run([{ type: "code_accepted" }, { type: "reset" }], second)).toEqual(initialLoginState());
  });

  it("los eventos de otro paso se ignoran", () => {
    const password = initialLoginState();
    expect(run([{ type: "code_accepted" }], password)).toBe(password);
    expect(run([{ type: "password_accepted", stage: "full" }], second)).toBe(second);
  });
});
