// Tema de la interfaz: sistema (sin atributo), claro u oscuro, guardado en una cookie.
// La cookie la lee un script en línea antes del primer pintado (ver InlineScript en el layout).
export const themeChoices = ["system", "light", "dark"] as const;
export type ThemeChoice = (typeof themeChoices)[number];

export const themeCookieName = "sw_theme";
export const themeChangeEvent = "sw-theme-change";

export const isThemeChoice = (v: string | null | undefined): v is ThemeChoice =>
  typeof v === "string" && (themeChoices as readonly string[]).includes(v);

/** Lee la elección de una cadena `document.cookie`. Sin cookie válida: "system". */
export function parseThemeCookie(cookie: string): ThemeChoice {
  const m = cookie.match(new RegExp(`(?:^|; )${themeCookieName}=(light|dark)(?:;|$)`));
  return m ? (m[1] as ThemeChoice) : "system";
}

/** El tema contrario al que se está viendo. Sin elección, lo que se ve es lo que diga el sistema. */
export function toggledTheme(choice: ThemeChoice, systemDark: boolean): "light" | "dark" {
  const dark = choice === "system" ? systemDark : choice === "dark";
  return dark ? "light" : "dark";
}

/** Script que pone `data-theme` en <html> antes de pintar. Sin cookie, no hace nada y manda el sistema. */
export const themeInitScript = `(function(){try{var m=document.cookie.match(/(?:^|; )${themeCookieName}=(light|dark)(?:;|$)/);if(m)document.documentElement.setAttribute("data-theme",m[1]);}catch(e){}})();`;

/** Solo en el navegador: aplica la elección, la recuerda en la cookie y avisa a quien la muestre. */
export function applyTheme(choice: ThemeChoice) {
  const root = document.documentElement;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  if (choice === "system") {
    root.removeAttribute("data-theme");
    document.cookie = `${themeCookieName}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  } else {
    root.setAttribute("data-theme", choice);
    document.cookie = `${themeCookieName}=${choice}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
  }
  window.dispatchEvent(new Event(themeChangeEvent));
}
