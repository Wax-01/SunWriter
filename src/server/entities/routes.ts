// Instancia única de los handlers de fichas, grupos y tipos para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createEntityHandlers, type EntityHandlers } from "./http";
import { createEntityService } from "./service";

let handlers: EntityHandlers | undefined;

export function entityHandlers(): EntityHandlers {
  handlers ??= createEntityHandlers(
    createEntityService({ sql: getSql() }),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
