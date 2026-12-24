import { type NextRequest, connection } from "next/server";
import { searchHandlers } from "@/server/search/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/search">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return searchHandlers().searchProject(req, ctx);
}
