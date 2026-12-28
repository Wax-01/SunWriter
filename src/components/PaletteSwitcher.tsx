"use client";

import { useId, useSyncExternalStore } from "react";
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
    <fieldset className="flex min-w-0 items-center">
      <legend className="sr-only">{dict.paletteLabel}</legend>
      {/* El inicial arriba y los demás de dos en dos: no caben en una fila en el menú del editor ni en un móvil. */}
      <div className="grid grid-cols-2 rounded-control border border-border bg-sheet">
        {palettes.map((palette) => (
          <label
            key={palette}
            className="relative inline-flex min-h-10 min-w-10 cursor-pointer items-center justify-center px-3 text-sm transition-colors duration-(--duration-state) ease-(--ease-state) nth-1:col-span-2 nth-1:rounded-t-[0.3rem] nth-4:rounded-bl-[0.3rem] nth-5:rounded-br-[0.3rem] hover:bg-surface has-checked:bg-accent has-checked:text-on-accent has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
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
            {labels[palette]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
