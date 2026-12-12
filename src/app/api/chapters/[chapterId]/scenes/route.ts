import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/chapters/[chapterId]/scenes">;

export const POST = (req: NextRequest, ctx: Ctx) => h().createScene(req, ctx);
