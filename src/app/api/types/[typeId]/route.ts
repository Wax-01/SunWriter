import { type NextRequest } from "next/server";
import { entityHandlers as h } from "@/server/entities/routes";

type Ctx = RouteContext<"/api/types/[typeId]">;

export const PATCH = (req: NextRequest, ctx: Ctx) => h().updateType(req, ctx);

export const DELETE = (req: NextRequest, ctx: Ctx) => h().deleteType(req, ctx);
