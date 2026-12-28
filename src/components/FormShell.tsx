import type { ReactNode } from "react";

// Contenedor de los formularios de cuenta: una sola hoja sobre la superficie, con título,
// el resumen de errores (FormMessage) arriba y un pie con el enlace a la otra pantalla.
export function FormShell({ title, summary, footer, children }: { title: string; summary?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-md px-4 py-10">
      <div className="rounded-sheet border border-divider bg-sheet p-6 sm:p-8">
        <h1 className="heading-display mb-6 text-xl font-semibold">{title}</h1>
        <div className="flex flex-col gap-5">
          {summary}
          {children}
        </div>
      </div>
      {footer && <p className="mt-6 text-center text-base text-text-muted">{footer}</p>}
    </div>
  );
}
