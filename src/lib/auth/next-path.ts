// La página pedida antes de ingresar (`?next=`). Solo se aceptan rutas propias, con idioma, que exigen sesión:
// cualquier otra cosa (otro origen, `//sitio`, un esquema…) se descarta y se va a la biblioteca (ADR 0015).
import { hasLocale, type Locale } from "../../i18n/config";

/** Rutas (sin el prefijo de idioma) que exigen sesión. Las usa también el proxy. */
const protectedPaths = ["/projects", "/templates", "/account"];

export const isProtected = (path: string) => protectedPaths.some((p) => path === p || path.startsWith(`${p}/`));

const BASE = "http://internal.invalid";

/** La ruta, tal cual, si es segura; null si no. */
export function safeNextPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//")) return null;
  // Barras invertidas, espacios y controles: el navegador los reinterpreta.
  if (/[\\\s\u0000-\u001f\u007f]/.test(value)) return null;
  const path = value.split(/[?#]/)[0];
  // Nuestras rutas no llevan nada codificado: un `%` podría esconder una barra o un punto.
  if (path.includes("%") || path.includes("//")) return null;
  const url = new URL(value, BASE);
  // Si la URL cambia al interpretarla (`..`, otro origen), no es la ruta que dice ser.
  if (url.origin !== BASE || url.pathname !== path) return null;
  const locale = path.split("/")[1];
  if (!hasLocale(locale) || !isProtected(path.slice(locale.length + 1))) return null;
  return value;
}

/** El ingreso, recordando adónde se iba. */
export function loginPath(lang: Locale, next?: string): string {
  const safe = safeNextPath(next);
  return safe ? `/${lang}/login?next=${encodeURIComponent(safe)}` : `/${lang}/login`;
}

/** Un libro o algo dentro de él: es de quien lo creó. */
const bookPath = /^\/[^/]+\/projects\/[^/?#]/;

/**
 * Adónde se va después de ingresar. Viniendo de una demo, vigente o vencida, los libros pedidos son los de la demo:
 * con otra cuenta darían «no encontrado», así que se va a la biblioteca.
 */
export function afterLoginPath(lang: Locale, next: unknown, fromDemo = false): string {
  const safe = safeNextPath(next);
  return safe && !(fromDemo && bookPath.test(safe)) ? safe : `/${lang}/projects`;
}
