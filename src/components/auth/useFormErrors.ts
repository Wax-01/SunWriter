"use client";

import { useEffect, useRef, useState } from "react";
import type { AuthField } from "@/i18n/auth-errors";

export type FormErrorState = {
  /** Cuenta los envíos fallidos: cada uno mueve el foco. */
  attempt: number;
  fieldErrors: Partial<Record<AuthField, string>>;
  /** Texto general (error del servidor) o null. */
  message: string | null;
  /** Aviso informativo (no es un error), por ejemplo el de `mfa_pending`. */
  notice: boolean;
};

const empty: FormErrorState = { attempt: 0, fieldErrors: {}, message: null, notice: false };

/**
 * Estado de errores de un formulario y manejo del foco: tras un envío con errores, el foco va al primer
 * campo con error (en el orden de `order`) o, si no hay campos, al resumen.
 */
export function useFormErrors(order: readonly AuthField[]) {
  const [state, setState] = useState<FormErrorState>(empty);
  const summaryRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.attempt === 0) return;
    const first = order.find((f) => state.fieldErrors[f]);
    const field = first ? formRef.current?.elements.namedItem(first) : null;
    if (field instanceof HTMLElement) field.focus();
    else summaryRef.current?.focus();
  }, [state, order]);

  const fail = (next: Omit<FormErrorState, "attempt">) => setState((s) => ({ ...next, attempt: s.attempt + 1 }));
  /** Vuelve al estado vacío (por ejemplo, tras un ingreso exitoso, para que la página conservada no guarde errores viejos). */
  const reset = () => setState(empty);
  return { state, fail, reset, summaryRef, formRef };
}
