// Instancia única de los handlers de las sagas para las rutas de Next.
import "server-only";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getEnv } from "../env";
import { createSeriesHandlers, type SeriesHandlers } from "./http";
import { createSeriesService } from "./service";

let handlers: SeriesHandlers | undefined;

export function seriesHandlers(): SeriesHandlers {
  handlers ??= createSeriesHandlers(
    createSeriesService({ sql: getSql() }),
    createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
  );
  return handlers;
}
