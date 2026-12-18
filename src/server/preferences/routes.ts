// Instancias únicas del servicio y los handlers de preferencias para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createPreferencesHandlers, type PreferencesHandlers } from "./http";
import { createPreferencesService, type PreferencesService } from "./service";

let service: PreferencesService | undefined;
let handlers: PreferencesHandlers | undefined;

export function preferencesService(): PreferencesService {
  service ??= createPreferencesService({ sql: getSql() });
  return service;
}

export function preferencesHandlers(): PreferencesHandlers {
  handlers ??= createPreferencesHandlers(
    preferencesService(),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
