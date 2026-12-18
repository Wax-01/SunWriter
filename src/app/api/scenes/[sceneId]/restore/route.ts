import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/restore">;

export const POST = (req: NextRequest, ctx: Ctx) => h().restoreScene(req, ctx);
