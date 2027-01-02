// Instancia única de los handlers de la escaleta para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createOutlineHandlers, type OutlineHandlers } from "./http";
import { createOutlineService } from "./service";

let handlers: OutlineHandlers | undefined;

export function outlineHandlers(): OutlineHandlers {
  handlers ??= createOutlineHandlers(
    createOutlineService({ sql: getSql() }),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
