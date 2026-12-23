import { type NextRequest, connection } from "next/server";
import { exportHandlers as h } from "@/server/exports/routes";

type Ctx = RouteContext<"/api/exports/[exportId]/file">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().download(req, ctx);
}
