import { type NextRequest } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/groups/[groupId]/types">;

export const POST = (req: NextRequest, ctx: Ctx) => h().createType(req, ctx);
