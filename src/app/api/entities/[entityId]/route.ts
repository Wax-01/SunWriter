import { type NextRequest, connection } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/entities/[entityId]">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getEntity(req, ctx);
}

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateEntity(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteEntity(req, ctx);
