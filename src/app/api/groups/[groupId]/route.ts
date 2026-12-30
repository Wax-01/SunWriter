import { type NextRequest, connection } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/groups/[groupId]">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getGroup(req, ctx);
}

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateGroup(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteGroup(req, ctx);
