import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/chapters/[chapterId]">;

export const PATCH = (req: NextRequest, ctx: Ctx) => h().renameChapter(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteChapter(req, ctx);
