import { connection, type NextRequest } from "next/server";
import { exportHandlers } from "@/server/exports/routes";

export async function GET(req: NextRequest) {
  await connection(); // procesa trabajos: nunca se pre-renderiza ni se cachea
  return exportHandlers().process(req);
}
