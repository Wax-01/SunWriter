// Caso de uso de la demo: reutilizar la vigente o crear cuenta, contenido y sesión. No conoce HTTP.
import { AuthError, type AuthService, type IssuedSession, type PublicUser } from "../auth/service";
import type { DemoLocale } from "./sample-content";

export type DemoDeps = {
  auth: Pick<AuthService, "getSession" | "createDemoAccount" | "issueDemoSession" | "deleteAccount">;
  seed: (userId: string, locale: DemoLocale) => Promise<void>;
};

/** session es null cuando se reutiliza la demo de la petición: su cookie no cambia. */
export type DemoStart = { user: PublicUser; session: IssuedSession | null };

export function createDemoService({ auth, seed }: DemoDeps) {
  return {
    async start(input: { token: string | undefined; ip: string; locale: DemoLocale }): Promise<DemoStart> {
      const current = await auth.getSession(input.token);
      // Una sesión a medias (mfa_pending) no es una cuenta a la que se haya entrado: se crea la demo.
      if (current?.stage === "full") {
        if (current.user.demoExpiresAt) return { user: current.user, session: null };
        throw new AuthError("already_authenticated", "Ya tienes una sesión iniciada. Ciérrala para probar la demo.");
      }

      const user = await auth.createDemoAccount(input.ip);
      try {
        await seed(user.id, input.locale);
        return { user, session: await auth.issueDemoSession(user.id, user.demoExpiresAt) };
      } catch (err) {
        // Sin cuentas a medias. Si el borrado también falla, la cuenta vence sola y la borra el mantenimiento.
        await auth.deleteAccount(user.id).catch((e: unknown) => console.error("[demo] no se pudo borrar la cuenta", e));
        throw err;
      }
    },
  };
}

export type DemoService = ReturnType<typeof createDemoService>;
