import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/content">;

export const PUT = (req: NextRequest, ctx: Ctx) => h().saveContent(req, ctx);
