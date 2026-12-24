"use client";

import { useEffect, useRef } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { Difference } from "@/lib/entities/draft";
import { Button } from "../Button";

type Props = {
  unsure: boolean;
  differences: Difference[];
  label: (id: string) => string;
  busy: boolean;
  onKeepMine: () => void;
  onUseSaved: () => void;
  dict: Dictionary["entities"];
};

// Los campos que difieren, lo escrito junto a lo guardado. No se sobrescribe nada hasta elegir.
export function ConflictCompare({ unsure, differences, label, busy, onKeepMine, onUseSaved, dict }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="flex flex-col gap-4 rounded-sheet border border-error bg-error-surface p-4">
      <div className="flex flex-col gap-1">
        <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold">
          {unsure ? dict.unsureTitle : dict.conflictTitle}
        </h2>
        <p>{dict.conflictBody}</p>
      </div>
      {differences.map(({ id, mine, saved }) => (
        <div key={id} className="flex flex-col gap-1">
          <h3 className="font-semibold break-words">{label(id)}</h3>
          <dl className="grid gap-2 sm:grid-cols-2">
            {[[dict.mine, mine], [dict.theirs, saved]].map(([side, value]) => (
              <div key={side} className="min-w-0 rounded-control border border-border bg-sheet p-3">
                <dt className="text-sm font-medium text-text-muted">{side}</dt>
                <dd className="break-words whitespace-pre-wrap">{value || <span className="text-text-muted">{dict.emptyValue}</span>}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <div className="flex flex-wrap gap-3">
        <Button onClick={onKeepMine} loading={busy} loadingLabel={dict.saving}>
          {dict.keepMine}
        </Button>
        <Button variant="secondary" onClick={onUseSaved} disabled={busy}>
          {dict.useSaved}
        </Button>
      </div>
    </section>
  );
}
