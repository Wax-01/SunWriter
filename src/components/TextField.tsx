import { useId, type InputHTMLAttributes, type ReactNode } from "react";
import { WarningCircle } from "@phosphor-icons/react/ssr";

export type TextFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, "id" | "name" | "aria-invalid" | "aria-describedby"> & {
  /** El `name` del input (el formulario lo usa para leer el valor y llevar el foco). */
  name: string;
  label: string;
  hint?: string;
  error?: string;
  /** Contenido a la derecha dentro del campo (por ejemplo, el botón de mostrar contraseña). */
  trailing?: ReactNode;
};

// Estados: normal, hover (borde más marcado), foco (anillo global), deshabilitado, cargando (solo lectura) y error.
const inputClasses =
  "min-h-11 w-full rounded-control border border-border bg-sheet px-3 text-base text-text " +
  "placeholder:text-text-muted hover:border-text " +
  "transition-colors duration-(--duration-state) ease-(--ease-state) " +
  "read-only:bg-disabled-surface disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-surface disabled:text-disabled-text " +
  "aria-invalid:border-error aria-invalid:border-2";

export function TextField({ name, label, hint, error, trailing, className, ...rest }: TextFieldProps) {
  // Ids propios de cada instancia: Next conserva la página anterior oculta en el documento, y con ids fijos
  // (por ejemplo "field-email") dos páginas compartirían ids y las etiquetas apuntarían al campo equivocado.
  const id = useId();
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(" ") || undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium">
        {label}
      </label>
      {hint && (
        <p id={hintId} className="text-sm text-text-muted">
          {hint}
        </p>
      )}
      <div className="relative">
        <input
          id={id}
          name={name}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={`${inputClasses} ${trailing ? "pr-12" : ""} ${className ?? ""}`}
          {...rest}
        />
        {trailing && <div className="absolute inset-y-0 right-0 flex items-center pr-1">{trailing}</div>}
      </div>
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-error">
          <WarningCircle aria-hidden="true" weight="regular" size={20} className="mt-px shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
