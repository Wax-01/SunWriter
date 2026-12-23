// Instancia única de los handlers de la exportación para las rutas de Next.
import "server-only";
import { after } from "next/server";
import { createSessionGuard } from "../auth/http";
import { authService } from "../auth/routes";
import { getSql } from "../db/client";
import { getCronSecret, getEnv } from "../env";
import { createExportHandlers, type ExportHandlers } from "./http";
import { createExportProcessor } from "./processor";
import { createExportService } from "./service";

let handlers: ExportHandlers | undefined;

export function exportHandlers(): ExportHandlers {
  handlers ??= createExportHandlers({
    service: createExportService({ sql: getSql() }),
    processor: createExportProcessor({ sql: getSql() }),
    requireSession: createSessionGuard(authService(), { secureCookies: getEnv().secureCookies }),
    schedule: (task) => after(task),
    cronSecret: getCronSecret,
  });
  return handlers;
}
