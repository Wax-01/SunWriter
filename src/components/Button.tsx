import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps } from "react";

export type ButtonVariant = "primary" | "secondary";

// Todos los botones de la app salen de aquí, así se ven igual en cada pantalla.
// Estados: normal, hover, foco (anillo global del token --focus), activo, deshabilitado, cargando y error (ver FormMessage).
const base =
  "inline-flex min-h-11 min-w-11 items-center justify-center rounded-control border px-4 text-base font-medium " +
  "transition-colors duration-(--duration-state) ease-(--ease-state) " +
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-surface disabled:text-disabled-text";

const variants: Record<ButtonVariant, string> = {
  primary: "border-transparent bg-accent text-on-accent hover:bg-accent-hover active:bg-accent-active",
  secondary: "border-border bg-sheet text-text hover:bg-surface active:bg-divider",
};

export const buttonClasses = (variant: ButtonVariant = "primary") => `${base} ${variants[variant]}`;

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  /** Mientras envía: el botón se deshabilita y muestra `loadingLabel`. */
  loading?: boolean;
  loadingLabel?: string;
};

export function Button({ variant = "primary", loading = false, loadingLabel, children, className, disabled, type = "button", ...rest }: ButtonProps) {
  return (
    <button
      type={type}
      className={`${buttonClasses(variant)} ${className ?? ""}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && loadingLabel ? loadingLabel : children}
    </button>
  );
}

/** Un enlace con la apariencia de un botón. */
export function ButtonLink({ variant = "primary", className, ...rest }: ComponentProps<typeof Link> & { variant?: ButtonVariant }) {
  return <Link className={`${buttonClasses(variant)} ${className ?? ""}`} {...rest} />;
}
