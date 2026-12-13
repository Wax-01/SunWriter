import { type NextRequest, connection } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/templates/[kind]">;

export async function GET(req: NextRequest, ctx: Ctx) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().getTemplate(req, ctx);
}

export const PUT = (req: NextRequest, ctx: Ctx) => h().saveTemplate(req, ctx);
