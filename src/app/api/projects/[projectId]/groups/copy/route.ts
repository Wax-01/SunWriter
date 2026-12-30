import { type NextRequest } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/groups/copy">;

export const POST = (req: NextRequest, ctx: Ctx) => h().copyProjectGroups(req, ctx);
