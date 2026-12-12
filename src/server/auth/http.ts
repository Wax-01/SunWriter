// Capa HTTP de autenticación: validación de entrada (zod), cookies de sesión y mapeo de errores.
// Es una fábrica que recibe el servicio, para poder probarla con una BD de pruebas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import {
  AuthError, type AuthErrorCode, type AuthService, type CurrentSession, type IssuedSession, type PublicUser,
} from "./service";

const email = z.string().trim().toLowerCase().pipe(z.email({ message: "Email inválido" }));
const schemas = {
  register: z.object({
    email,
    name: z.string().trim().min(1, "El nombre es obligatorio").max(100),
    // Mínimo de 8 (NIST SP 800-63B); el máximo solo evita cuerpos enormes.
    password: z.string().min(8, "La contraseña debe tener al menos 8 caracteres").max(256),
  }),
  login: z.object({ email, password: z.string().min(1).max(256) }),
  verify: z.object({ method: z.enum(["totp", "backup"]), code: z.string().trim().min(1).max(32) }),
  activate: z.object({ code: z.string().trim().min(1).max(32) }),
  disable: z.object({ password: z.string().min(1).max(256) }),
};

const STATUS: Record<AuthErrorCode, number> = {
  rate_limited: 429, email_taken: 409, invalid_credentials: 401, unauthenticated: 401, mfa_required: 403,
  invalid_code: 401, code_reused: 401, too_many_attempts: 429,
  mfa_already_active: 409, mfa_not_pending: 409, mfa_not_active: 409,
};

export type HttpOptions = {
  /** Cookies Secure con prefijo __Host- (producción). */
  secureCookies: boolean;
  /** Confiar en x-real-ip / x-forwarded-for (solo detrás de un proxy que las fije, como Vercel). */
  trustProxyHeaders: boolean;
};

/** __Host-: el navegador exige Secure, Path=/ y sin Domain; impide que un subdominio la sobrescriba. */
export const sessionCookieName = (secure: boolean) => (secure ? "__Host-sw_session" : "sw_session");

const publicUser = (u: PublicUser) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

/** Para las demás APIs: exige una sesión completa (contraseña y, si aplica, segundo factor). */
export function createSessionGuard(auth: AuthService, opts: Pick<HttpOptions, "secureCookies">) {
  const cookieName = sessionCookieName(opts.secureCookies);
  return async function requireSession(req: NextRequest): Promise<CurrentSession> {
    const s = await auth.getSession(req.cookies.get(cookieName)?.value);
    if (!s) throw new HttpError(401, "unauthenticated", "Inicia sesión para continuar.");
    if (s.stage !== "full") throw new HttpError(403, "mfa_required", "Falta verificar el segundo factor.");
    return s;
  };
}

export function createAuthHandlers(auth: AuthService, opts: HttpOptions) {
  const cookieName = sessionCookieName(opts.secureCookies);
  const cookieBase = { httpOnly: true, sameSite: "lax" as const, secure: opts.secureCookies, path: "/" };

  const tokenOf = (req: NextRequest) => req.cookies.get(cookieName)?.value;
  const ipOf = (req: NextRequest) => clientIp(req, opts.trustProxyHeaders);
  const withSession = (res: NextResponse, s: IssuedSession) => {
    res.cookies.set(cookieName, s.token, { ...cookieBase, expires: s.expiresAt });
    return res;
  };
  const clearSession = (res: NextResponse) => {
    res.cookies.set(cookieName, "", { ...cookieBase, maxAge: 0 });
    return res;
  };

  const handler = createHandlerFactory((err) => {
    if (!(err instanceof AuthError)) return null;
    const retry = err.code === "rate_limited" ? Number(err.details?.retryAfterSeconds) : NaN;
    const res = errorResponse(
      STATUS[err.code], err.code, err.message, err.details,
      Number.isFinite(retry) ? { "Retry-After": String(retry) } : undefined,
    );
    // Si el servicio invalidó la sesión, también se borra la cookie.
    return err.code === "too_many_attempts" || err.code === "unauthenticated" ? clearSession(res) : res;
  }, "auth");

  return {
    register: handler(async (req) => {
      const body = await readBody(req, schemas.register);
      const { user, session } = await auth.register({ ...body, ip: ipOf(req) });
      return withSession(NextResponse.json({ user: publicUser(user), stage: session.stage }, { status: 201 }), session);
    }),

    login: handler(async (req) => {
      const body = await readBody(req, schemas.login);
      const { user, session } = await auth.login({ ...body, ip: ipOf(req) });
      // Con 2FA activo, el usuario aún no queda autenticado: solo se revela que falta el segundo paso.
      const res = session.stage === "full" ? { stage: session.stage, user: publicUser(user) } : { stage: session.stage };
      return withSession(NextResponse.json(res), session);
    }),

    verifySecondFactor: handler(async (req) => {
      const { method, code } = await readBody(req, schemas.verify);
      const session = await auth.verifySecondFactor(tokenOf(req), method, code);
      return withSession(NextResponse.json({ stage: session.stage }), session);
    }),

    me: handler(async (req) => {
      const s = await auth.getSession(tokenOf(req));
      if (!s) return clearSession(errorResponse(401, "unauthenticated", "Inicia sesión para continuar."));
      if (s.stage !== "full") return NextResponse.json({ stage: s.stage });
      return NextResponse.json({ stage: s.stage, user: publicUser(s.user), mfa: await auth.mfaStatus(s.user.id) });
    }, { mutates: false }),

    startEnrollment: handler(async (req) => NextResponse.json(await auth.startEnrollment(tokenOf(req)))),

    activateEnrollment: handler(async (req) => {
      const { code } = await readBody(req, schemas.activate);
      return NextResponse.json(await auth.activateEnrollment(tokenOf(req), code));
    }),

    disableMfa: handler(async (req) => {
      const { password } = await readBody(req, schemas.disable);
      await auth.disableMfa(tokenOf(req), password);
      return NextResponse.json({ ok: true });
    }),

    logout: handler(async (req) => {
      await auth.logout(tokenOf(req));
      return clearSession(NextResponse.json({ ok: true }));
    }),
  };
}

export type AuthHandlers = ReturnType<typeof createAuthHandlers>;
