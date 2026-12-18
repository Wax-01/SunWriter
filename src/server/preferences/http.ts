// Capa HTTP de las preferencias. Exige sesión completa.
import { NextResponse, type NextRequest } from "next/server";
import type { CurrentSession } from "../auth/service";
import { createHandlerFactory, readBody } from "../http/common";
import { updatePreferencesSchema } from "./schemas";
import type { PreferencesService } from "./service";

export function createPreferencesHandlers(
  service: PreferencesService,
  requireSession: (req: NextRequest) => Promise<CurrentSession>,
) {
  // El servicio no lanza errores de dominio: lo que no es HttpError es un fallo inesperado (500).
  const handler = createHandlerFactory(() => null, "preferences");
  const userOf = async (req: NextRequest) => (await requireSession(req)).user.id;

  return {
    // GET /api/me/preferences
    get: handler(async (req) => NextResponse.json(await service.getPreferences(await userOf(req))), { mutates: false }),

    // PATCH /api/me/preferences
    update: handler(async (req) => {
      const userId = await userOf(req);
      const patch = await readBody(req, updatePreferencesSchema);
      return NextResponse.json(await service.updatePreferences(userId, patch));
    }),
  };
}

export type PreferencesHandlers = ReturnType<typeof createPreferencesHandlers>;
