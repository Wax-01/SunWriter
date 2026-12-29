"use client";

import { useId, useSyncExternalStore } from "react";
import { Check } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { applyPalette, defaultPalette, paletteChangeEvent, palettes, parsePaletteCookie, type Palette } from "@/lib/palette";
import { chosenHere } from "./palette-choice";

const subscribe = (onChange: () => void) => {
  window.addEventListener(paletteChangeEvent, onChange);
  return () => window.removeEventListener(paletteChangeEvent, onChange);
};
const getSnapshot = () => parsePaletteCookie(document.cookie);
const getServerSnapshot = (): Palette => defaultPalette;

/** Selector de estilo. Lo aplica al momento; quien lo muestra guarda la elección en la cuenta (`onSelect`). */
export function PaletteSwitcher({ dict, onSelect }: { dict: Dictionary["nav"]; onSelect: (palette: Palette) => void }) {
  const current = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  // Un grupo de radios por instancia: Next conserva páginas ocultas en el documento.
  const name = useId();
  const labels: Record<Palette, string> = {
    garden: dict.paletteGarden,
    sunflower: dict.paletteSunflower,
    lighthouse: dict.paletteLighthouse,
    sunset: dict.paletteSunset,
    neutral: dict.paletteNeutral,
  };
  return (
    <fieldset className="w-full min-w-0">
      <legend className="sr-only">{dict.paletteLabel}</legend>
      {/* El inicial arriba, a todo el ancho, y los demás de dos en dos: así caben en el menú del editor y en un móvil. */}
      <div className="grid grid-cols-2 gap-1.5">
        {palettes.map((palette) => (
          <label
            key={palette}
            // El elegido lleva marca, borde doble y negrita: no se distingue solo por el color.
            className="relative flex min-h-10 min-w-24 cursor-pointer flex-col gap-1 rounded-control border border-border bg-sheet p-1.5 text-sm transition-colors duration-(--duration-state) ease-(--ease-state) nth-1:col-span-2 hover:bg-surface has-checked:border-text has-checked:font-semibold has-checked:ring-1 has-checked:ring-text has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={palette}
              checked={current === palette}
              onChange={() => {
                chosenHere();
                applyPalette(palette);
                onSelect(palette);
              }}
              // Pulsar el que ya está marcado vuelve a guardarlo: así se reintenta si el guardado falló.
              onClick={() => current === palette && onSelect(palette)}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            {/* Muestra: fondo, hoja, texto y acento del estilo, en el modo activo (globals.css, `data-swatch`). */}
            <span data-swatch={palette} aria-hidden="true" className="flex rounded-sm border border-divider bg-surface p-1">
              <span className="flex h-6 w-full items-center justify-between gap-2 rounded-sm bg-sheet px-2">
                <span className="h-1 w-3/5 rounded-full bg-text" />
                <span className="size-3 shrink-0 rounded-full bg-accent" />
              </span>
            </span>
            <span className="flex items-center justify-center gap-1">
              {current === palette && <Check aria-hidden="true" size={14} weight="bold" />}
              {labels[palette]}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
