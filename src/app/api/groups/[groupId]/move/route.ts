import { type NextRequest } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/groups/[groupId]/move">;

export const POST = (req: NextRequest, ctx: Ctx) => h().moveGroup(req, ctx);
