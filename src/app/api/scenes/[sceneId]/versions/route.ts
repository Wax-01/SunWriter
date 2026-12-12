import { type NextRequest, connection } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/versions">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().listVersions(req, ctx);
}

export const POST = (req: NextRequest, ctx: Ctx) => h().createVersion(req, ctx);
