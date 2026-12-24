"use client";

// Aviso al salir con cambios sin guardar: al cerrar o recargar (lo pone el navegador) y al usar un enlace de la app. El
// botón «atrás» no se puede frenar de forma fiable en Next (ADR 0013).
import { useEffect, useState, type ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { ConfirmDialog } from "./ConfirmDialog";

/** Quién tiene cambios ahora. Una página oculta por Next limpia sus efectos y deja de contar. */
const unsaved = new Set<symbol>();

export function useLeaveWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const token = Symbol();
    unsaved.add(token);
    const onBeforeUnload = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      unsaved.delete(token);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [dirty]);
}

type GuardedLinkProps = Omit<ComponentProps<typeof Link>, "href" | "onNavigate"> & {
  href: string;
  leave: Dictionary["leave"];
};

/** Un `Link` que pregunta antes de salir si hay cambios sin guardar. */
export function GuardedLink({ href, leave, ...rest }: GuardedLinkProps) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Link
        href={href}
        onNavigate={(event) => {
          if (unsaved.size === 0) return;
          event.preventDefault();
          setAsking(true);
        }}
        {...rest}
      />
      {asking && (
        <ConfirmDialog
          open
          title={leave.title}
          confirmLabel={leave.confirm}
          cancelLabel={leave.cancel}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            router.push(href);
          }}
        >
          <p>{leave.body}</p>
        </ConfirmDialog>
      )}
    </>
  );
}
