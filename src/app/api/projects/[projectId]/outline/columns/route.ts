import { type NextRequest } from "next/server";
import { outlineHandlers as h } from "@/server/outline/routes";

type Ctx = RouteContext<"/api/projects/[projectId]/outline/columns">;

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateColumns(req, ctx);
