import { type NextRequest } from "next/server";
import { outlineHandlers as h } from "@/server/outline/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/synopsis">;

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateSynopsis(req, ctx);
