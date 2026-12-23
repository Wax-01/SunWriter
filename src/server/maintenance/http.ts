// Capa HTTP del mantenimiento (GET /api/cron/maintenance). La llama un programador, no un navegador:
// no lleva Origin ni cookie, así que la protege un secreto en la cabecera Authorization.
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { createHandlerFactory, errorResponse } from "../http/common";
import type { MaintenanceReport } from "./service";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Comparación en tiempo constante; se comparan hashes para que tampoco se filtre el largo. */
function isAuthorized(header: string | null, secret: string | null): boolean {
  return secret !== null && header !== null && timingSafeEqual(digest(header), digest(`Bearer ${secret}`));
}

export function createMaintenanceHandlers(deps: {
  secret: () => string | null;
  run: () => Promise<MaintenanceReport>;
}) {
  const handler = createHandlerFactory(() => null, "maintenance");

  return {
    run: handler(async (req: NextRequest) => {
      const secret = deps.secret();
      if (secret === null) console.error("[maintenance] CRON_SECRET falta o tiene menos de 32 caracteres");
      // La misma respuesta si el secreto falta, es incorrecto o no está configurado.
      if (!isAuthorized(req.headers.get("authorization"), secret)) {
        return errorResponse(401, "unauthenticated", "No autorizado.");
      }
      const report = await deps.run();
      return NextResponse.json(report, { status: report.ok ? 200 : 500 });
    }, { mutates: false }),
  };
}

export type MaintenanceHandlers = ReturnType<typeof createMaintenanceHandlers>;
