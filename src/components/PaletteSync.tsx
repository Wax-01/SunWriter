"use client";

import { useLayoutEffect, useRef } from "react";
import { applyPalette, parsePaletteCookie, type Palette } from "@/lib/palette";
import { wasChosenHere } from "./palette-choice";

// Iguala este navegador con el estilo guardado en la cuenta, por ejemplo en un dispositivo nuevo.
export function PaletteSync({ palette }: { palette: Palette }) {
  // Una vez por página: al volver a una que Next conservó oculta, su dato puede ser viejo.
  const done = useRef(false);
  useLayoutEffect(() => {
    if (done.current || wasChosenHere()) return;
    done.current = true;
    if (parsePaletteCookie(document.cookie) !== palette) applyPalette(palette);
  }, [palette]);
  return null;
}
