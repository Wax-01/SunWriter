import { type NextRequest, connection } from "next/server";
import { outlineHandlers as h } from "@/server/outline/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/outline">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getOutline(req, ctx);
}
