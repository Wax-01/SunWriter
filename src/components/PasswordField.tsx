"use client";

import { useState } from "react";
import { Eye, EyeSlash } from "@phosphor-icons/react/ssr";
import { TextField, type TextFieldProps } from "./TextField";

type PasswordFieldProps = Omit<TextFieldProps, "type" | "trailing"> & {
  showLabel: string;
  hideLabel: string;
};

// Campo de contraseña con botón para mostrarla u ocultarla. Se puede pegar y el gestor de contraseñas funciona
// (no se bloquea nada; el `autoComplete` lo decide quien lo usa).
export function PasswordField({ showLabel, hideLabel, ...rest }: PasswordFieldProps) {
  const [visible, setVisible] = useState(false);
  const Icon = visible ? EyeSlash : Eye;
  return (
    <TextField
      {...rest}
      type={visible ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      trailing={
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          className="inline-flex size-10 items-center justify-center rounded-control text-text transition-colors duration-(--duration-state) ease-(--ease-state) hover:bg-surface active:bg-divider"
        >
          <Icon aria-hidden="true" weight="regular" size={22} />
          <span className="sr-only">{visible ? hideLabel : showLabel}</span>
        </button>
      }
    />
  );
}
