"use client";

import { Moon, Sun } from "@phosphor-icons/react/ssr";
import { applyTheme, parseThemeCookie, toggledTheme } from "@/lib/theme";

// Un solo botón para claro y oscuro. Qué icono y qué nombre muestra lo decide CSS con el tema que se está
// viendo: es correcto desde el primer pintado y sigue al sistema si cambia. Sin JavaScript no aparece.
export function ThemeToggle({ toDark, toLight }: { toDark: string; toLight: string }) {
  return (
    <button
      type="button"
      onClick={() =>
        applyTheme(toggledTheme(parseThemeCookie(document.cookie), window.matchMedia("(prefers-color-scheme: dark)").matches))
      }
      className="theme-toggle inline-flex size-10 cursor-pointer items-center justify-center rounded-control border border-border bg-sheet hover:bg-surface"
    >
      <span className="only-light">
        <Moon aria-hidden="true" size={20} />
        <span className="sr-only">{toDark}</span>
      </span>
      <span className="only-dark">
        <Sun aria-hidden="true" size={20} />
        <span className="sr-only">{toLight}</span>
      </span>
    </button>
  );
}
