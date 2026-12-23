// Instancia única de los handlers del mantenimiento para las rutas de Next.
import "server-only";
import { getSql } from "../db/client";
import { getCronSecret } from "../env";
import { createMaintenanceHandlers, type MaintenanceHandlers } from "./http";
import { runMaintenance } from "./service";

let handlers: MaintenanceHandlers | undefined;

export function maintenanceHandlers(): MaintenanceHandlers {
  handlers ??= createMaintenanceHandlers({ secret: getCronSecret, run: () => runMaintenance({ sql: getSql() }) });
  return handlers;
}
