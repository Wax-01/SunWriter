"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft } from "@phosphor-icons/react/ssr";
import { translateManuscriptError } from "@/i18n/manuscript-errors";
import { fill } from "@/i18n/format";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { manuscriptApi, type Trash } from "@/lib/manuscript/client";
import { Button } from "../Button";
import { Skeleton } from "../Skeleton";

type TrashPanelProps = {
  projectId: string;
  lang: Locale;
  dict: Dictionary["editor"];
  errors: Dictionary["errors"];
  onBack: () => void;
  /** Algo volvió: hay que recargar la estructura. */
  onRestored: () => void;
  /** Pone la restauración en la fila de los cambios de estructura. false: no se pudo. */
  queueRestore: (restore: () => Promise<boolean>) => Promise<void>;
  /** El nombre numerado de cada capítulo vivo, por id. */
  chapterNames: ReadonlyMap<string, string>;
  /** Una escena borrada se ve como el texto de su capítulo, y no se cuentan las que lleva un capítulo. */
  withoutScenes: boolean;
};

export function TrashPanel({ projectId, lang, dict, errors, onBack, onRestored, queueRestore, chapterNames, withoutScenes }: TrashPanelProps) {
  const [trash, setTrash] = useState<Trash | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Escena cuyo capítulo también está borrado y se ofreció restaurar. */
  const [blocked, setBlocked] = useState<{ sceneId: string; chapterId: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const t = dict.trashPanel;
  const dates = new Intl.DateTimeFormat(lang, { dateStyle: "medium" });

  const load = useCallback(async () => {
    const result = await manuscriptApi.listTrash(projectId);
    if (result.ok) setTrash(result.data);
    else setMessage(translateManuscriptError(errors, result.error));
  }, [projectId, errors]);

  useEffect(() => {
    let cancelled = false;
    void manuscriptApi.listTrash(projectId).then((result) => {
      if (cancelled) return;
      if (result.ok) setTrash(result.data);
      else setMessage(translateManuscriptError(errors, result.error));
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, errors]);

  async function restore(id: string, run: () => ReturnType<typeof manuscriptApi.restoreScene | typeof manuscriptApi.restoreChapter>, chapterId?: string) {
    setBusy(id);
    setMessage(null);
    setBlocked(null);
    let result!: Awaited<ReturnType<typeof run>>;
    await queueRestore(async () => (result = await run()).ok);
    setBusy(null);
    if (!result.ok) {
      setMessage(translateManuscriptError(errors, result.error));
      if (result.error.code === "chapter_deleted" && chapterId) setBlocked({ sceneId: id, chapterId });
      return;
    }
    onRestored();
    await load();
  }

  async function restoreWithChapter({ sceneId, chapterId }: { sceneId: string; chapterId: string }) {
    setBusy(sceneId);
    setMessage(null);
    let chapter!: Awaited<ReturnType<typeof manuscriptApi.restoreChapter>>;
    // Las dos en el mismo turno de la fila: exportar no puede colarse en medio.
    await queueRestore(async () => {
      chapter = await manuscriptApi.restoreChapter(chapterId);
      // La que se borró con el capítulo ya volvió; la borrada aparte necesita su propia restauración.
      if (!chapter.ok || chapter.data.sceneIds.includes(sceneId)) return chapter.ok;
      return (await manuscriptApi.restoreScene(sceneId)).ok;
    });
    if (chapter.ok) {
      setBlocked(null);
      onRestored();
    } else {
      setMessage(translateManuscriptError(errors, chapter.error));
    }
    setBusy(null);
    await load();
  }

  const until = (date: string) => fill(t.until, { date: dates.format(new Date(date)) });
  // Un capítulo borrado no tiene número: solo su título.
  const chapterTitle = (title: string) => title || dict.structure.untitledChapter;
  const chapterOf = (c: { id: string; title: string; deleted: boolean }) =>
    (c.deleted ? undefined : chapterNames.get(c.id)) ?? chapterTitle(c.title);
  const sceneTitle = (title: string) => title || dict.structure.untitledScene;
  const empty = trash && trash.chapters.length === 0 && trash.scenes.length === 0;

  const row = (id: string, title: string, details: string[], onRestore: () => void) => (
    <li key={id} className="flex flex-col items-start gap-1 border-b border-divider py-3">
      <span className="text-base font-medium break-words">{title}</span>
      {details.map((detail) => (
        <span key={detail} className="text-sm text-text-muted">
          {detail}
        </span>
      ))}
      <Button variant="secondary" onClick={onRestore} loading={busy === id} aria-label={fill(t.restoreNamed, { title })}>
        {t.restore}
      </Button>
    </li>
  );

  return (
    <section aria-label={dict.trash} className="flex flex-col gap-2 p-3">
      <button type="button" onClick={onBack} autoFocus className="flex min-h-9 items-center gap-1.5 self-start rounded-control px-2 text-sm hover:bg-sheet">
        <ArrowLeft aria-hidden="true" size={16} />
        {t.back}
      </button>
      <h2 className="text-lg font-semibold">{dict.trash}</h2>
      <p className="text-sm text-text-muted">{t.body}</p>
      <div role="status" className="text-sm">
        {message && <p className="rounded-control border border-error bg-error-surface p-2">{message}</p>}
      </div>
      {blocked && (
        <Button onClick={() => restoreWithChapter(blocked)} loading={busy === blocked.sceneId}>
          {t.restoreChapter}
        </Button>
      )}
      {!trash && !message && (
        <div aria-busy="true" className="flex flex-col gap-2">
          <span className="sr-only">{t.loading}</span>
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
      {empty && <p className="text-base text-text-muted">{t.empty}</p>}
      {trash && !empty && (
        <ul>
          {trash.chapters.map((c) =>
            row(
              c.id,
              chapterTitle(c.title),
              [...(withoutScenes ? [] : [fill(t.included, { n: c.scenes.length })]), until(c.restorableUntil)],
              () => restore(c.id, () => manuscriptApi.restoreChapter(c.id)),
            ),
          )}
          {trash.scenes.map((s) =>
            row(
              s.id,
              withoutScenes ? fill(t.textOf, { title: chapterOf(s.chapter) }) : sceneTitle(s.title),
              [...(withoutScenes ? [] : [fill(t.inChapter, { title: chapterOf(s.chapter) })]), until(s.restorableUntil)],
              () => restore(s.id, () => manuscriptApi.restoreScene(s.id), s.chapter.id),
            ),
          )}
        </ul>
      )}
    </section>
  );
}
