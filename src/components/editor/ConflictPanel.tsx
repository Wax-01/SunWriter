"use client";

import { useId } from "react";
import { fill } from "@/i18n/format";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { firstDifference } from "@/lib/editor/conflict";
import { countWords, docToText, type DocNode } from "@/server/manuscript/content";
import { Button } from "../Button";
import { DocPreview } from "./DocPreview";

/** Caracteres iguales a partir de los cuales se salta el comienzo de un párrafo. */
const LONG_PREFIX = 300;
const CONTEXT = 80;
const MAX_BLOCKS = 12;

/** Los bloques desde un poco antes de la primera diferencia. */
function excerpt(doc: DocNode, block: number, offset: number): { blocks: DocNode[]; skipped: boolean } {
  const all = doc.content ?? [];
  if (block < 0) return { blocks: all.slice(0, MAX_BLOCKS), skipped: false };
  if (offset > LONG_PREFIX) {
    let skip = offset - CONTEXT;
    const [first, ...rest] = all.slice(block, block + MAX_BLOCKS);
    const content = (first?.content ?? []).flatMap((leaf) => {
      const text = leaf.text ?? "";
      const cut = Math.min(skip, text.length);
      skip -= cut;
      return cut === text.length ? [] : [{ ...leaf, text: text.slice(cut) }];
    });
    return { blocks: first ? [{ ...first, content }, ...rest] : [], skipped: true };
  }
  const start = Math.max(0, block - 1);
  return { blocks: all.slice(start, start + MAX_BLOCKS), skipped: start > 0 };
}

function Side({ title, doc, block, offset, dict }: { title: string; doc: DocNode; block: number; offset: number; dict: Dictionary["editor"] }) {
  const id = useId();
  const { blocks, skipped } = excerpt(doc, block, offset);
  const words = countWords(docToText(doc));
  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-1">
      <h3 id={id} className="text-base font-semibold">
        {title}
      </h3>
      <p className="text-sm text-text-muted">{words === 1 ? dict.wordsOne : fill(dict.wordsOther, { n: words })}</p>
      {/* Con foco para poder desplazarla con el teclado. */}
      <div tabIndex={0} role="group" aria-labelledby={id} className="max-h-64 overflow-y-auto rounded-control border border-border bg-sheet p-3">
        {skipped && <p className="text-sm text-text-muted">{dict.conflict.earlier}</p>}
        <DocPreview blocks={blocks} />
      </div>
    </section>
  );
}

type ConflictPanelProps = {
  mine: DocNode;
  server: DocNode;
  dict: Dictionary["editor"];
  busy: boolean;
  onSaveAsNew: () => void;
  onKeepMine: () => void;
};

export function ConflictPanel({ mine, server, dict, busy, onSaveAsNew, onKeepMine }: ConflictPanelProps) {
  const id = useId();
  const { block, offset } = firstDifference(mine, server);
  const t = dict.conflict;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-4 rounded-sheet border border-error bg-error-surface p-4">
      <div role="alert">
        <h2 id={id} className="text-lg font-semibold">
          {t.title}
        </h2>
        <p className="text-base">{t.body}</p>
      </div>
      {docToText(mine) === docToText(server) && <p className="text-base">{t.onlyFormat}</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Side title={t.mine} doc={mine} block={block} offset={offset} dict={dict} />
        <Side title={t.server} doc={server} block={block} offset={offset} dict={dict} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col items-start gap-1.5">
          <Button onClick={onSaveAsNew} loading={busy} loadingLabel={t.working} aria-describedby={`${id}-new`}>
            {t.saveAsNew}
          </Button>
          <p id={`${id}-new`} className="text-sm">
            {t.saveAsNewHint}
          </p>
        </div>
        <div className="flex flex-col items-start gap-1.5">
          <Button variant="secondary" onClick={onKeepMine} disabled={busy} aria-describedby={`${id}-keep`}>
            {t.keepMine}
          </Button>
          <p id={`${id}-keep`} className="text-sm">
            {t.keepMineHint}
          </p>
        </div>
      </div>
    </section>
  );
}
