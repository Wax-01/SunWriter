// Esqueleto de carga: bloques quietos con la forma del contenido. No es un spinner y no se anima.
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`rounded-control bg-skeleton ${className}`} />;
}

/** Relleno de <Suspense> para las páginas con formulario. `label` es el texto "Cargando…" del diccionario. */
export function FormSkeleton({ label, fields = 2 }: { label: string; fields?: number }) {
  return (
    <div role="status" aria-busy="true" className="mx-auto w-full max-w-md px-4 py-10">
      <span className="sr-only">{label}</span>
      <div className="flex flex-col gap-5 rounded-sheet border border-divider bg-sheet p-6 sm:p-8">
        <Skeleton className="h-7 w-2/5" />
        {Array.from({ length: fields }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-11 w-full" />
          </div>
        ))}
        <Skeleton className="h-11 w-full" />
      </div>
    </div>
  );
}
