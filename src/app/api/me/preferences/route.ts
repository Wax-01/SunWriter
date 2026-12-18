import { type NextRequest, connection } from "next/server";
import { preferencesHandlers as h } from "@/server/preferences/routes";

export async function GET(req: NextRequest) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().get(req);
}

export const PATCH = (req: NextRequest) => h().update(req);
