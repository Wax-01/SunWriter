import { useId, type TextareaHTMLAttributes } from "react";
import { WarningCircle } from "@phosphor-icons/react/ssr";

export type TextAreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id" | "name" | "aria-invalid" | "aria-describedby"> & {
  name: string;
  label: string;
  error?: string;
};

// Los mismos estados que TextField: normal, hover, foco (anillo global), deshabilitado, solo lectura y error.
const classes =
  "min-h-28 w-full resize-y rounded-control border border-border bg-sheet px-3 py-2 text-base text-text " +
  "field-sizing-content placeholder:text-text-muted hover:border-text " +
  "transition-colors duration-(--duration-state) ease-(--ease-state) " +
  "read-only:bg-disabled-surface disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-surface disabled:text-disabled-text " +
  "aria-invalid:border-error aria-invalid:border-2";

export function TextArea({ name, label, error, className, ...rest }: TextAreaProps) {
  // Ids por instancia: Next conserva ocultas las páginas anteriores.
  const id = useId();
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium break-words">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        aria-invalid={error ? true : undefined}
        aria-describedby={errorId}
        className={`${classes} ${className ?? ""}`}
        {...rest}
      />
      {error && (
        <p id={errorId} className="flex items-start gap-1.5 text-sm text-error">
          <WarningCircle aria-hidden="true" weight="regular" size={20} className="mt-px shrink-0" />
          <span>{error}</span>
        </p>
      )}
    </div>
  );
}
