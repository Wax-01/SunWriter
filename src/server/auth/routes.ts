// Instancias únicas del servicio y los handlers de auth para las rutas de Next (src/app/api/**/route.ts).
import "server-only";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createAuthHandlers, type AuthHandlers } from "./http";
import { createAuthService, type AuthService } from "./service";

let service: AuthService | undefined;
let handlers: AuthHandlers | undefined;

export function authService(): AuthService {
  if (!service) {
    const env = getEnv();
    service = createAuthService({
      sql: getSql(), keyring: env.totpKeyring, backupPepper: env.backupPepper, issuer: env.totpIssuer,
    });
  }
  return service;
}

export function authHandlers(): AuthHandlers {
  if (!handlers) {
    const env = getEnv();
    handlers = createAuthHandlers(authService(), {
      secureCookies: env.secureCookies, trustProxyHeaders: env.trustProxyHeaders,
    });
  }
  return handlers;
}
