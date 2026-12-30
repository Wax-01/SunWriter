import { type NextRequest } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/types/[typeId]/move">;

export const POST = (req: NextRequest, ctx: Ctx) => h().moveType(req, ctx);
