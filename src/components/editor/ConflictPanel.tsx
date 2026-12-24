"use client";

import { useId } from "react";
import { fill } from "@/i18n/format";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { excerpt, firstDifference, type FirstDifference } from "@/lib/editor/conflict";
import { withCurrentNames } from "@/lib/editor/mentions";
import { countWords, docToText, type DocNode } from "@/server/manuscript/content";
import { Button } from "../Button";
import { DocPreview } from "./DocPreview";
import { useMentionNames } from "./mentions";

function Side({ title, doc, difference, dict }: { title: string; doc: DocNode; difference: FirstDifference; dict: Dictionary["editor"] }) {
  const id = useId();
  const { blocks, skipped } = excerpt(doc, difference);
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

export function ConflictPanel({ mine: ownText, server: serverText, dict, busy, onSaveAsNew, onKeepMine }: ConflictPanelProps) {
  const id = useId();
  // Con los nombres actuales en los dos, lo que se compara y se recorta es lo que se ve.
  const names = useMentionNames();
  const mine = withCurrentNames(ownText, names);
  const server = withCurrentNames(serverText, names);
  const difference = firstDifference(mine, server);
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
        <Side title={t.mine} doc={mine} difference={difference} dict={dict} />
        <Side title={t.server} doc={server} difference={difference} dict={dict} />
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
