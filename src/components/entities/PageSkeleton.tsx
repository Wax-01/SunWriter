import { Skeleton } from "../Skeleton";

/** Relleno de las páginas de fichas y plantillas mientras cargan. */
export function PageSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-10">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-8 w-2/5" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  );
}
