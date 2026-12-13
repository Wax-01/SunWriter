import { type NextRequest, connection } from "next/server";
import { seriesHandlers as h } from "@/server/series/routes";

type Ctx = RouteContext<"/api/series/[seriesId]">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getSeries(req, ctx);
}

export const PATCH = (req: NextRequest, ctx: Ctx) => h().renameSeries(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteSeries(req, ctx);
