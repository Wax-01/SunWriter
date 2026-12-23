import { connection, type NextRequest } from "next/server";
import { maintenanceHandlers } from "@/server/maintenance/routes";

export async function GET(req: NextRequest) {
  await connection(); // borra datos: nunca se pre-renderiza ni se cachea
  return maintenanceHandlers().run(req);
}
