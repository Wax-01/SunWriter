// Proxy (antes middleware): idioma en la ruta y comprobación optimista de la sesión.
// No decide nada definitivo: si hay cookie de sesión no sabe si es válida ni si está completa (`mfa_pending`).
// La comprobación real se hace en el servidor, en cada página (src/lib/auth/session.ts).
import { NextResponse, type NextRequest } from "next/server";
import { sessionCookieNameFor } from "@/lib/auth/cookie";
import { isProtected, safeNextPath } from "@/lib/auth/next-path";
import { hasLocale, localeCookieName, matchLocale, type Locale } from "@/i18n/config";

function preferredLocale(request: NextRequest): Locale {
  const fromCookie = request.cookies.get(localeCookieName)?.value;
  if (hasLocale(fromCookie)) return fromCookie;
  return matchLocale(request.headers.get("accept-language"));
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const first = pathname.split("/")[1];

  // Sin prefijo de idioma: se redirige al de la cookie, al de Accept-Language o al español.
  if (!hasLocale(first)) {
    const url = request.nextUrl.clone();
    url.pathname = `/${preferredLocale(request)}${pathname === "/" ? "" : pathname}`;
    return NextResponse.redirect(url);
  }

  const rest = pathname.slice(first.length + 1) || "/";
  const secure = process.env.NODE_ENV === "production";
  if (isProtected(rest) && !request.cookies.has(sessionCookieNameFor(secure))) {
    const url = request.nextUrl.clone();
    url.pathname = `/${first}/login`;
    url.search = "";
    // Se recuerda la página pedida para volver a ella tras ingresar.
    const next = safeNextPath(`${pathname}${request.nextUrl.search}`);
    if (next) url.searchParams.set("next", next);
    return NextResponse.redirect(url);
  }

  const response = NextResponse.next();
  // Recordar el idioma visitado. Las precargas de enlaces no cuentan como una visita.
  const isPrefetch = request.headers.has("next-router-prefetch");
  if (!isPrefetch && request.cookies.get(localeCookieName)?.value !== first) {
    response.cookies.set(localeCookieName, first, {
      path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax", secure,
    });
  }
  return response;
}

export const config = {
  // Fuera: la API, los archivos internos de Next y cualquier archivo con extensión (favicon.ico, imágenes…).
  matcher: ["/((?!api(?:/|$)|_next|.*\\..*).*)"],
};
