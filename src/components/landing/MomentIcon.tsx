import { Lamp, Moon, MoonStars, Sun, SunHorizon, Waves } from "@phosphor-icons/react/ssr";

export type Moment = "morning" | "afternoon" | "evening" | "night";

/**
 * Atardecer en el mar con dos iconos a tamaño completo, para que el trazo pese como el de los demás: el sol de
 * SunHorizon sin sus líneas de horizonte y, debajo, dos de las tres olas de Waves. Las medidas van en la
 * cuadrícula de 256 de los iconos.
 */
function SunsetAtSea({ size }: { size: number }) {
  const place = (top: number, bottom: number, shift: number) => ({
    clipPath: `inset(${(top / 256) * 100}% 0 ${(bottom / 256) * 100}% 0)`,
    translate: `0 ${(shift / 256) * size}px`,
  });
  return (
    <span className="relative block" style={{ width: size, height: size }}>
      <SunHorizon size={size} className="absolute inset-0" style={place(0, 112, -22)} />
      <Waves size={size} className="absolute inset-0" style={place(102, 0, 31)} />
    </span>
  );
}

// Cada momento tiene un icono con el tema claro y otro con el oscuro; CSS muestra el que toca (landing.css).
export function MomentIcon({ moment, size }: { moment: Moment; size: number }) {
  const [light, dark] = {
    morning: [<SunHorizon key="l" size={size} />, <SunsetAtSea key="d" size={size} />],
    afternoon: [<Sun key="l" size={size} />, <Moon key="d" size={size} />],
    evening: [<SunsetAtSea key="l" size={size} />, <MoonStars key="d" size={size} />],
    night: [<Moon key="l" size={size} />, <Lamp key="d" size={size} />],
  }[moment];
  return (
    <span aria-hidden="true" className="inline-flex shrink-0">
      <span className="only-light leading-none">{light}</span>
      <span className="only-dark leading-none">{dark}</span>
    </span>
  );
}

/** Separador de libro al empezar un momento: una línea, el icono y otra línea. Solo decora. */
export function Separator({ moment }: { moment: Moment }) {
  return (
    <div aria-hidden="true" className="moment-separator">
      <MomentIcon moment={moment} size={32} />
    </div>
  );
}
