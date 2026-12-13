import type { NextRequest } from "next/server";
import { seriesHandlers as h } from "@/server/series/routes";

type Ctx = RouteContext<"/api/series/[seriesId]/projects/[projectId]">;

export const DELETE = (req: NextRequest, ctx: Ctx) => h().removeProject(req, ctx);
