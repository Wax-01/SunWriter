import type { ReactNode } from "react";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { buttonClasses } from "./Button";
import { GuardedLink } from "./leave-guard";

type Props = {
  href: string;
  leave: Dictionary["leave"];
  /** El texto dice adónde se vuelve. */
  children: ReactNode;
};

/** El botón de volver de las páginas: un enlace, que pregunta antes de salir si hay cambios sin guardar. */
export function BackLink({ href, leave, children }: Props) {
  return (
    <GuardedLink href={href} leave={leave} className={`${buttonClasses("secondary")} gap-2 self-start py-2`}>
      <ArrowLeft aria-hidden="true" size={18} className="shrink-0" />
      {children}
    </GuardedLink>
  );
}
