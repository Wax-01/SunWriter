"use client";

import { useLayoutEffect, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import type { Orphan } from "@/lib/entities/draft";
import { Button } from "../Button";

type Props = {
  orphans: Orphan[];
  /** Cómo se llamaba el campo; null si no se sabe. */
  nameOf: (key: string) => string | null;
  disabled: boolean;
  onRemove: (key: string) => void;
  onKeep: (key: string) => void;
  dict: Dictionary["entities"];
};

// Valores de campos que la ficha ya no tiene: solo se copian o se borran (al guardar).
export function OrphanValues({ orphans, nameOf, disabled, onRemove, onKeep, dict }: Props) {
  const [copied, setCopied] = useState<string | null>(null);
  useLayoutEffect(() => () => setCopied(null), []);

  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(dict.copied);
    } catch {
      setCopied(dict.copyFailed);
    }
  }

  return (
    <section className="flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold">{dict.orphansTitle}</h2>
        <p className="text-sm text-text-muted">{dict.orphansHint}</p>
      </div>
      {orphans.map(({ key, value, stored, unsaved, removing }, index) => {
        const name = nameOf(key) ?? fill(dict.orphanName, { n: index + 1 });
        return (
          <div key={key} className="flex flex-col gap-2 rounded-control border border-divider bg-sheet p-3">
            <h3 className="text-sm font-medium break-words text-text-muted">{name}</h3>
            <p className={`break-words whitespace-pre-wrap ${removing ? "line-through" : ""}`}>{value}</p>
            {unsaved && <p className="text-sm text-error">{dict.orphanUnsaved}</p>}
            {unsaved && stored && (
              <div className="rounded-control border border-divider p-2">
                <p className="text-sm font-medium text-text-muted">{dict.orphanStored}</p>
                <p className={`break-words whitespace-pre-wrap ${removing ? "line-through" : ""}`}>{stored}</p>
              </div>
            )}
            {removing && <p className="text-sm">{dict.willRemove}</p>}
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" aria-label={fill(dict.copyNamed, { name })} onClick={() => void copy(value)}>
                {dict.copy}
              </Button>
              {/* El mismo botón cambia de oficio: así el foco no se pierde al pulsarlo. */}
              <Button
                variant="secondary"
                disabled={disabled}
                aria-label={fill(removing ? dict.keepNamed : dict.removeNamed, { name })}
                onClick={() => (removing ? onKeep(key) : onRemove(key))}
              >
                {removing ? dict.keep : dict.remove}
              </Button>
            </div>
          </div>
        );
      })}
      <p role="status" className="text-sm">
        {copied}
      </p>
    </section>
  );
}
