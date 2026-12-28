import { Children, type ReactNode, type Ref } from "react";
import { CheckCircle, Info, WarningCircle } from "@phosphor-icons/react/ssr";

export type MessageKind = "error" | "info" | "success";

const styles: Record<MessageKind, { box: string; icon: string; Icon: typeof Info }> = {
  error: { box: "border-error bg-error-surface", icon: "text-error", Icon: WarningCircle },
  info: { box: "border-border bg-surface", icon: "text-text-muted", Icon: Info },
  success: { box: "border-success bg-success-surface", icon: "text-success", Icon: CheckCircle },
};

type FormMessageProps = {
  kind?: MessageKind;
  title?: string;
  children?: ReactNode;
  /** Para llevar el foco al resumen tras un envío con errores. */
  ref?: Ref<HTMLDivElement>;
};

// La región `aria-live` está siempre en la página, aunque no haya mensaje: así el lector de pantalla
// anuncia el contenido cuando aparece. El texto del mensaje dice qué pasó y cómo seguir.
export function FormMessage({ kind = "error", title, children, ref }: FormMessageProps) {
  const { box, icon, Icon } = styles[kind];
  const hasContent = Boolean(title) || Children.toArray(children).length > 0;
  return (
    <div ref={ref} tabIndex={-1} aria-live="polite" aria-atomic="true" className="rounded-control">
      {hasContent && (
        <div className={`flex gap-3 rounded-control border p-4 ${box}`}>
          <Icon aria-hidden="true" weight="regular" size={24} className={`shrink-0 ${icon}`} />
          <div className="flex min-w-0 flex-col gap-1 text-base text-text">
            {title && <p className="font-semibold">{title}</p>}
            {children}
          </div>
        </div>
      )}
    </div>
  );
}
