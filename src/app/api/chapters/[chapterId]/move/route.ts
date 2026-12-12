import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/chapters/[chapterId]/move">;

export const POST = (req: NextRequest, ctx: Ctx) => h().moveChapter(req, ctx);
