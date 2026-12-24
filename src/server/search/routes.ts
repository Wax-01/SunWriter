// Instancia única de los handlers de la búsqueda para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createSearchHandlers, type SearchHandlers } from "./http";
import { createSearchService } from "./service";

let handlers: SearchHandlers | undefined;

export function searchHandlers(): SearchHandlers {
  handlers ??= createSearchHandlers(
    createSearchService({ sql: getSql() }),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
