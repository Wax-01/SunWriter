import type { NextRequest } from "next/server";
import { seriesHandlers as h } from "@/server/series/routes";

type Ctx = RouteContext<"/api/series/[seriesId]/projects/[projectId]/move">;

export const POST = (req: NextRequest, ctx: Ctx) => h().moveProject(req, ctx);
