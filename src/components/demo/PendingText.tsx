"use client";

import { useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { fill } from "@/i18n/format";
import { Button } from "../Button";
import { copyText, downloadText } from "../clipboard";

// Copiar o descargar el texto que una demo dejó sin guardar. Lo usan la demo vencida y la confirmación de empezar otra.
export function PendingText({ texts, dict }: { texts: string[]; dict: Dictionary["demo"] }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const all = texts.map((text, i) => (texts.length > 1 ? `${fill(dict.pendingItem, { n: i + 1 })}\n\n${text}` : text)).join("\n\n\n");
  return (
    <>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => void copyText(all).then(setCopied)}>
          {dict.copy}
        </Button>
        <Button variant="secondary" onClick={() => downloadText(dict.fileName, all)}>
          {dict.download}
        </Button>
      </div>
      <p role="status" className="text-sm">
        {copied === null ? "" : copied ? dict.copied : dict.copyFailed}
      </p>
    </>
  );
}
