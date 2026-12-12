import { type NextRequest } from "next/server";
import { manuscriptHandlers as h } from "@/server/manuscript/routes";

type Ctx = RouteContext<"/api/scenes/[sceneId]/versions/[versionId]/restore">;

export const POST = (req: NextRequest, ctx: Ctx) => h().restoreVersion(req, ctx);
