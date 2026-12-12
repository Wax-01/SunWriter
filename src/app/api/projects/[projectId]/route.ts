import { type NextRequest, connection } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/projects/[projectId]">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getOutline(req, ctx);
}

export const PATCH = (req: NextRequest, ctx: Ctx) => h().renameProject(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteProject(req, ctx);
