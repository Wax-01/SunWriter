import Image from "next/image";

type Shot = { src: string; width: number; height: number };

type ScreenshotProps = {
  image: { light: Shot; dark: Shot };
  alt: string;
  /** La primera captura está a la vista al entrar: pide prioridad. */
  eager?: boolean;
  className?: string;
  /** Ancho con el que se muestra, para descargar el tamaño justo. */
  sizes: string;
};

// Una captura por tema. Las dos van diferidas: la que CSS oculta no se descarga (guía de next/image, «Theme
// detection»). Con `eager` la visible pide prioridad, sin adelantar la descarga de la otra.
export function Screenshot({ image, alt, eager = false, className = "", sizes }: ScreenshotProps) {
  return (
    <>
      {(["light", "dark"] as const).map((theme) => (
        <Image
          key={theme}
          src={image[theme]}
          alt={alt}
          sizes={sizes}
          loading="lazy"
          fetchPriority={eager ? "high" : undefined}
          className={`only-${theme} h-auto w-full rounded-sheet border border-border ${className}`}
        />
      ))}
    </>
  );
}
