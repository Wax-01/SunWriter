// Instancia única de los handlers del manuscrito para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createManuscriptHandlers, type ManuscriptHandlers } from "./http";
import { createManuscriptService } from "./service";

let handlers: ManuscriptHandlers | undefined;

export function manuscriptHandlers(): ManuscriptHandlers {
  handlers ??= createManuscriptHandlers(
    createManuscriptService({ sql: getSql() }),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
