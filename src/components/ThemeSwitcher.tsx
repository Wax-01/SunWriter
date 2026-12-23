"use client";

import { useId, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { applyTheme, parseThemeCookie, themeChangeEvent, type ThemeChoice } from "@/lib/theme";

const subscribe = (onChange: () => void) => {
  window.addEventListener(themeChangeEvent, onChange);
  return () => window.removeEventListener(themeChangeEvent, onChange);
};
const getSnapshot = () => parseThemeCookie(document.cookie);
// En el servidor no se conoce la cookie: se muestra "sistema" y el navegador corrige al hidratar.
const getServerSnapshot = (): ThemeChoice => "system";

// Grupo de radios nativos: se maneja con flechas y Tab, y el lector de pantalla anuncia el grupo.
export function ThemeSwitcher({ dict }: { dict: Dictionary["nav"] }) {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // Un grupo de radios por instancia: Next conserva páginas ocultas en el documento.
  const name = useId();
  const options: { value: ThemeChoice; label: string; Icon: typeof Sun }[] = [
    { value: "system", label: dict.themeSystem, Icon: Monitor },
    { value: "light", label: dict.themeLight, Icon: Sun },
    { value: "dark", label: dict.themeDark, Icon: Moon },
  ];
  return (
    <fieldset className="flex min-w-0 items-center">
      <legend className="sr-only">{dict.themeLabel}</legend>
      <div className="flex rounded-control border border-border bg-sheet">
        {options.map(({ value, label, Icon }) => (
          <label
            key={value}
            className="relative inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center gap-1.5 px-2.5 text-sm transition-colors duration-(--duration-state) ease-(--ease-state) first:rounded-l-[0.3rem] last:rounded-r-[0.3rem] hover:bg-surface has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={current === value}
              onChange={() => applyTheme(value)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            <Icon aria-hidden="true" weight="regular" size={20} />
            <span className="sr-only sm:not-sr-only">{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
