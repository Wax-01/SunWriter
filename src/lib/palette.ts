// Estilo de la interfaz: Neutra (sin atributo), Jardín, Girasol, Faro o Atardecer, recordado en una cookie para pintarlo sin parpadeo.
// La cuenta guarda la misma elección (preferencia `palette`); la cookie es su copia en este navegador.
export const palettes = ["neutral", "garden", "sunflower", "lighthouse", "sunset"] as const;
export type Palette = (typeof palettes)[number];

/** El estilo inicial. Es el único sin `data-palette` ni cookie. */
export const defaultPalette = "neutral" satisfies Palette;

export const paletteCookieName = "sw_palette";
export const paletteChangeEvent = "sw-palette-change";

// Los que llevan `data-palette`: todos menos el inicial.
const cookiePattern = `(?:^|; )${paletteCookieName}=(${palettes.filter((p) => p !== defaultPalette).join("|")})(?:;|$)`;

/** Lee el estilo de una cadena `document.cookie`. Sin cookie válida, el inicial. */
export function parsePaletteCookie(cookie: string): Palette {
  return (new RegExp(cookiePattern).exec(cookie)?.[1] as Palette | undefined) ?? defaultPalette;
}

/** Script que pone `data-palette` en <html> antes de pintar. Sin cookie, no hace nada y manda el inicial. */
export const paletteInitScript = `(function(){try{var m=document.cookie.match(/${cookiePattern}/);if(m)document.documentElement.setAttribute("data-palette",m[1]);}catch(e){}})();`;

/** Solo en el navegador: aplica el estilo, lo recuerda en la cookie y avisa a quien lo muestre. */
export function applyPalette(palette: Palette) {
  const root = document.documentElement;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  if (palette === defaultPalette) {
    root.removeAttribute("data-palette");
    document.cookie = `${paletteCookieName}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  } else {
    root.setAttribute("data-palette", palette);
    document.cookie = `${paletteCookieName}=${palette}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }
  window.dispatchEvent(new Event(paletteChangeEvent));
}
