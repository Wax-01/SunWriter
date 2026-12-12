import { type NextRequest, connection } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

export async function GET(req: NextRequest) {
  await connection(); // depende de la sesión: nunca se pre-renderiza ni se cachea
  return h().listProjects(req);
}

export const POST = (req: NextRequest) => h().createProject(req);
