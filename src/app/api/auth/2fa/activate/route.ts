import type { NextRequest } from "next/server";
import { authHandlers } from "@/server/auth/routes";

export const POST = (req: NextRequest) => authHandlers().activateEnrollment(req);
