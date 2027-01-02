import { type NextRequest } from "next/server";
import { outlineHandlers as h } from "@/server/outline/routes";

type Ctx = RouteContext<"/api/chapters/[chapterId]/outline">;

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateChapter(req, ctx);
