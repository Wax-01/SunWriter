import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/chapters">;

export const POST = (req: NextRequest, ctx: Ctx) => h().createChapter(req, ctx);
