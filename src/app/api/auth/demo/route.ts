import type { NextRequest } from "next/server";
import { demoHandlers } from "@/server/demo/routes";

export const POST = (req: NextRequest) => demoHandlers().start(req);
