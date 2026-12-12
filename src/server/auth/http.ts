// Capa HTTP de autenticación: validación de entrada (zod), cookies, CSRF y mapeo de errores.
// Es una fábrica que recibe el servicio, para poder probarla con una BD de pruebas.
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { AuthError, type AuthErrorCode, type AuthService, type IssuedSession, type PublicUser } from "./service";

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
  email_taken: 409, invalid_credentials: 401, unauthenticated: 401, mfa_required: 403,
  invalid_code: 401, code_reused: 401, too_many_attempts: 429,
  mfa_already_active: 409, mfa_not_pending: 409, mfa_not_active: 409,
};

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) {
    super(message);
  }
}

function errorResponse(status: number, code: string, message: string, details?: unknown) {
  return NextResponse.json({ error: { code, message, ...(details ? { details } : {}) } }, { status });
}

async function readBody<T extends z.ZodType>(req: NextRequest, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new HttpError(400, "invalid_input", "El cuerpo debe ser JSON.");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => ({ field: i.path.join("."), message: i.message }));
    throw new HttpError(400, "invalid_input", "Datos inválidos.", issues);
  }
  return parsed.data;
}

/**
 * CSRF: toda petición que cambia estado debe venir de nuestro propio origen. Junto con SameSite=Lax
 * (el navegador no manda la cookie en POST desde otro sitio), cubre también el "login CSRF".
 */
function assertSameOrigin(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (!origin || origin !== req.nextUrl.origin) {
    throw new HttpError(403, "forbidden_origin", "Origen no permitido.");
  }
}

const publicUser = (u: PublicUser) => ({ id: u.id, email: u.email, name: u.name, createdAt: u.createdAt });

export function createAuthHandlers(auth: AuthService, opts: { secureCookies: boolean }) {
  // __Host-: el navegador exige Secure, Path=/ y sin Domain; impide que un subdominio la sobrescriba.
  const cookieName = opts.secureCookies ? "__Host-sw_session" : "sw_session";
  const cookieBase = { httpOnly: true, sameSite: "lax" as const, secure: opts.secureCookies, path: "/" };

  const tokenOf = (req: NextRequest) => req.cookies.get(cookieName)?.value;
  const withSession = (res: NextResponse, s: IssuedSession) => {
    res.cookies.set(cookieName, s.token, { ...cookieBase, expires: s.expiresAt });
    return res;
  };
  const clearSession = (res: NextResponse) => {
    res.cookies.set(cookieName, "", { ...cookieBase, maxAge: 0 });
    return res;
  };

  function handler(fn: (req: NextRequest) => Promise<NextResponse>, { mutates = true } = {}) {
    return async (req: NextRequest): Promise<NextResponse> => {
      const res = await run(req);
      // Respuestas con datos de sesión: ningún proxy ni CDN debe guardarlas.
      res.headers.set("Cache-Control", "no-store");
      return res;
    };

    async function run(req: NextRequest): Promise<NextResponse> {
      try {
        if (mutates) assertSameOrigin(req);
        return await fn(req);
      } catch (err) {
        if (err instanceof HttpError) return errorResponse(err.status, err.code, err.message, err.details);
        if (err instanceof AuthError) {
          const res = errorResponse(STATUS[err.code], err.code, err.message, err.details);
          // Si el servicio invalidó la sesión, también se borra la cookie.
          return err.code === "too_many_attempts" || err.code === "unauthenticated" ? clearSession(res) : res;
        }
        console.error("[auth] error inesperado", err);
        return errorResponse(500, "internal", "Error interno.");
      }
    }
  }

  return {
    register: handler(async (req) => {
      const { user, session } = await auth.register(await readBody(req, schemas.register));
      return withSession(NextResponse.json({ user: publicUser(user), stage: session.stage }, { status: 201 }), session);
    }),

    login: handler(async (req) => {
      const { user, session } = await auth.login(await readBody(req, schemas.login));
      // Con 2FA activo, el usuario aún no queda autenticado: solo se revela que falta el segundo paso.
      const body = session.stage === "full" ? { stage: session.stage, user: publicUser(user) } : { stage: session.stage };
      return withSession(NextResponse.json(body), session);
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
