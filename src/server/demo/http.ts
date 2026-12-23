// Capa HTTP de la demo (POST /api/auth/demo).
import { NextResponse, type NextRequest } from "next/server";
import { authErrorResponse, publicUser, sessionCookieName, setSessionCookie, type HttpOptions } from "../auth/http";
import { clientIp, createHandlerFactory, readBody } from "../http/common";
import { createDemoSchema } from "./schemas";
import type { DemoService } from "./service";

export function createDemoHandlers(service: DemoService, opts: HttpOptions) {
  const cookieName = sessionCookieName(opts.secureCookies);
  const handler = createHandlerFactory((err) => authErrorResponse(err), "demo");

  return {
    start: handler(async (req: NextRequest) => {
      const { locale } = await readBody(req, createDemoSchema);
      const { user, session } = await service.start({
        token: req.cookies.get(cookieName)?.value, ip: clientIp(req, opts.trustProxyHeaders), locale,
      });
      const res = NextResponse.json({ user: publicUser(user), stage: "full" }, { status: session ? 201 : 200 });
      return session ? setSessionCookie(res, session, opts.secureCookies) : res;
    }),
  };
}

export type DemoHandlers = ReturnType<typeof createDemoHandlers>;
