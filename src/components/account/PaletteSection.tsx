"use client";

import { useState } from "react";
import { translateApiError, type ApiError } from "@/i18n/auth-errors";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { manuscriptApi } from "@/lib/manuscript/client";
import { FormMessage } from "../FormMessage";
import { PaletteSwitcher } from "../PaletteSwitcher";

type Props = { nav: Dictionary["nav"]; errors: Dictionary["errors"] };

export function PaletteSection({ nav, errors }: Props) {
  const [error, setError] = useState<ApiError | null>(null);
  return (
    <div className="flex flex-col items-start gap-3">
      <PaletteSwitcher
        dict={nav}
        onSelect={async (palette) => {
          setError(null);
          const result = await manuscriptApi.updatePreferences({ palette });
          if (!result.ok) setError(result.error);
        }}
      />
      <FormMessage>{error && <p>{translateApiError(errors, error).message}</p>}</FormMessage>
    </div>
  );
}
