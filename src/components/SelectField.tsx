import { useId, type SelectHTMLAttributes } from "react";

export type SelectFieldProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, "id"> & { label: string };

// Los mismos estados que TextField: normal, hover, foco (anillo global) y deshabilitado.
const classes =
  "min-h-11 w-full rounded-control border border-border bg-sheet px-3 text-base text-text hover:border-text " +
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-surface disabled:text-disabled-text";

export function SelectField({ label, className, children, ...rest }: SelectFieldProps) {
  // Id por instancia: Next conserva ocultas las páginas anteriores.
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium">
        {label}
      </label>
      <select id={id} className={`${classes} ${className ?? ""}`} {...rest}>
        {children}
      </select>
    </div>
  );
}
