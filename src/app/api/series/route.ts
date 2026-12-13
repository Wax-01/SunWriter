import { type NextRequest, connection } from "next/server";
import { seriesHandlers as h } from "@/server/series/routes";

export async function GET(req: NextRequest) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().listSeries(req);
}

export const POST = (req: NextRequest) => h().createSeries(req);
