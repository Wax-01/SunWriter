import { type NextRequest, connection } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/series/[seriesId]/entities">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().listSeriesEntities(req, ctx);
}

export const POST = (req: NextRequest, ctx: Ctx) => h().createSeriesEntity(req, ctx);
