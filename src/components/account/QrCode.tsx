import { encode } from "uqr";

type QrCodeProps = {
  /** La URI `otpauth://`: lleva el secreto y no sale del navegador. */
  uri: string;
  /** Texto alternativo, sin el secreto. */
  label: string;
};

/** Margen claro alrededor del código, en módulos: el que pide la norma para que se pueda leer. */
const QUIET_ZONE = 4;

// El QR se dibuja aquí, en el navegador (ADR 0015). Negro sobre blanco en los dos modos, a propósito sin los tokens
// del tema: muchas cámaras no leen un código invertido.
export function QrCode({ uri, label }: QrCodeProps) {
  const { data, size } = encode(uri, { ecc: "M", border: QUIET_ZONE });
  const path = data.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : ""))).join("");
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
      className="w-full max-w-60 shrink-0 self-start rounded-control"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
