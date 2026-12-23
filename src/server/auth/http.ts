// Capa HTTP de autenticación: validación de entrada (zod), cookies de sesión y mapeo de errores.
// Es una fábrica que recibe el servicio, para poder probarla con una BD de pruebas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { clientIp, createHandlerFactory, errorResponse, HttpError, readBody } from "../http/common";
import {
  AuthError, unauthenticatedError, type AuthErrorCode, type AuthService, type CurrentSession, type IssuedSession,
  type PublicUser,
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
  demo_expired: 401, demo_restricted: 403, already_authenticated: 409,
};

export type HttpOptions = {
  /** Cookies Secure con prefijo __Host- (producción). */
  secureCookies: boolean;
  /** Confiar en x-real-ip / x-forwarded-for (solo detrás de un proxy que las fije, como Vercel). */
  trustProxyHeaders: boolean;
};

/** __Host-: el navegador exige Secure, Path=/ y sin Domain; impide que un subdominio la sobrescriba. */
export const sessionCookieName = (secure: boolean) => (secure ? "__Host-sw_session" : "sw_session");

export const publicUser = (u: PublicUser) => (
  { id: u.id, email: u.email, name: u.name, createdAt: u.createdAt, demoExpiresAt: u.demoExpiresAt }
);

const cookieBase = (secure: boolean) => ({ httpOnly: true, sameSite: "lax" as const, secure, path: "/" });

export function setSessionCookie(res: NextResponse, s: IssuedSession, secure: boolean): NextResponse {
  res.cookies.set(sessionCookieName(secure), s.token, {
    ...cookieBase(secure), expires: s.cookieExpiresAt ?? s.expiresAt,
  });
  return res;
}

/** Respuesta JSON de un error del servicio de auth; null si el error es de otra cosa. */
export function authErrorResponse(err: unknown): NextResponse | null {
  if (!(err instanceof AuthError)) return null;
  const retry = err.code === "rate_limited" ? Number(err.details?.retryAfterSeconds) : NaN;
  return errorResponse(
    STATUS[err.code], err.code, err.message, err.details,
    Number.isFinite(retry) ? { "Retry-After": String(retry) } : undefined,
  );
}

/** Para las demás APIs: exige una sesión completa (contraseña y, si aplica, segundo factor). */
export function createSessionGuard(auth: AuthService, opts: Pick<HttpOptions, "secureCookies">) {
  const cookieName = sessionCookieName(opts.secureCookies);
  return async function requireSession(req: NextRequest): Promise<CurrentSession> {
    const token = req.cookies.get(cookieName)?.value;
    const s = await auth.getSession(token);
    if (!s) {
      const { code, message } = unauthenticatedError(token);
      throw new HttpError(401, code, message);
    }
    if (s.stage !== "full") throw new HttpError(403, "mfa_required", "Falta verificar el segundo factor.");
    return s;
  };
}

export function createAuthHandlers(auth: AuthService, opts: HttpOptions) {
  const cookieName = sessionCookieName(opts.secureCookies);

  const tokenOf = (req: NextRequest) => req.cookies.get(cookieName)?.value;
  const ipOf = (req: NextRequest) => clientIp(req, opts.trustProxyHeaders);
  const withSession = (res: NextResponse, s: IssuedSession) => setSessionCookie(res, s, opts.secureCookies);
  const clearSession = (res: NextResponse) => {
    res.cookies.set(cookieName, "", { ...cookieBase(opts.secureCookies), maxAge: 0 });
    return res;
  };

  const handler = createHandlerFactory((err) => {
    const res = authErrorResponse(err);
    if (!res) return null;
    const { code } = err as AuthError;
    // Si el servicio invalidó la sesión, también se borra la cookie. Con demo_expired no: la siguiente
    // petición ya diría unauthenticated.
    return code === "too_many_attempts" || code === "unauthenticated" ? clearSession(res) : res;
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
      const token = tokenOf(req);
      const s = await auth.getSession(token);
      if (!s) {
        const { code, message } = unauthenticatedError(token);
        const res = errorResponse(401, code, message);
        return code === "demo_expired" ? res : clearSession(res);
      }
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
