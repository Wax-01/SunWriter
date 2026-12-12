import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/move">;

export const POST = (req: NextRequest, ctx: Ctx) => h().moveScene(req, ctx);
