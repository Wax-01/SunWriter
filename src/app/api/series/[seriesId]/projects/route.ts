import type { NextRequest } from "next/server";
import { seriesHandlers as h } from "@/server/series/routes";

type Ctx = RouteContext<"/api/series/[seriesId]/projects">;

export const POST = (req: NextRequest, ctx: Ctx) => h().addProject(req, ctx);
