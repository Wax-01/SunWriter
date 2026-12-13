import { type NextRequest, connection } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/entities">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().listProjectEntities(req, ctx);
}

export const POST = (req: NextRequest, ctx: Ctx) => h().createProjectEntity(req, ctx);
