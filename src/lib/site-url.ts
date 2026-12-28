// Dirección pública de la app (SITE_URL), para las direcciones absolutas de los metadatos. Es opcional: sin un
// valor http(s) válido no se define y Next usa la suya.
export function siteUrl(value: string | undefined = process.env.SITE_URL): URL | undefined {
  if (!value) return undefined;
  const url = URL.parse(value.trim());
  return url && (url.protocol === "http:" || url.protocol === "https:") ? url : undefined;
}
