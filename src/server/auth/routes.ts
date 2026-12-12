// Instancia única de los handlers de auth para las rutas de Next (src/app/api/auth/**/route.ts).
import "server-only";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createAuthHandlers, type AuthHandlers } from "./http";
import { createAuthService } from "./service";

let handlers: AuthHandlers | undefined;

export function authHandlers(): AuthHandlers {
  if (!handlers) {
    const env = getEnv();
    const service = createAuthService({
      sql: getSql(), keyring: env.totpKeyring, backupPepper: env.backupPepper, issuer: env.totpIssuer,
    });
    handlers = createAuthHandlers(service, { secureCookies: env.secureCookies });
  }
  return handlers;
}
