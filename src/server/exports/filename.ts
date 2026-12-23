// Nombre del archivo a partir del título del libro, sin nada que rompa la cabecera Content-Disposition ni el
// sistema de archivos de quien descarga.
import { TEXTS, type ExportFormat, type ExportLocale } from "./format";

const MAX_LENGTH = 100;

/** Sin caracteres de control ni los que Windows o la cabecera no admiten; null si no queda ninguna letra o número. */
function safeBase(title: string): string | null {
  const clean = title
    .replace(/[\p{C}"\\/:*?<>|]/gu, " ")
    .replace(/\s+/g, " ");
  const cut = [...clean.trim()].slice(0, MAX_LENGTH).join("").replace(/^[. ]+|[. ]+$/g, "");
  return /[\p{L}\p{N}]/u.test(cut) ? cut : null;
}

export function exportFileName(title: string, format: ExportFormat, locale: ExportLocale) {
  const name = safeBase(title) ?? TEXTS[locale].fileName;
  // Para clientes sin filename*: sin acentos, y lo que no sea ASCII sencillo, fuera.
  const ascii = safeBase(name.normalize("NFKD").replace(/\p{M}/gu, "").replace(/[^A-Za-z0-9 ._-]+/g, " "));
  return { name: `${name}.${format}`, ascii: `${ascii ?? TEXTS[locale].fileName}.${format}` };
}

export function contentDisposition(title: string, format: ExportFormat, locale: ExportLocale): string {
  const { name, ascii } = exportFileName(title, format, locale);
  // RFC 5987: encodeURIComponent deja sin codificar ' ( ) *, que ahí no son válidos.
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
