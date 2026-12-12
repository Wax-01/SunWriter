import { connection, type NextRequest } from "next/server";
import { authHandlers } from "@/server/auth/routes";

export async function GET(req: NextRequest) {
  // Con Cache Components, un GET se pre-renderiza en el build si no lee datos de la petición.
  // Esta respuesta depende de la cookie de cada usuario: nunca debe quedar estática ni cacheada.
  await connection();
  return authHandlers().me(req);
}
