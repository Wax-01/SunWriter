"use client";

import { useId } from "react";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { Button } from "../Button";
import { paperClasses } from "./SceneFlow";

type WelcomeBoxProps = {
  dict: Dictionary["editor"]["welcome"];
  /** El libro ya se escribe sin escenas: el segundo botón no hace falta. */
  withoutScenes: boolean;
  /** Ya hay capítulos: el botón no crea otro. */
  hasChapters: boolean;
  /** Cuál de los dos botones está en marcha. */
  busy: "scenes" | "without" | null;
  error: string | null;
  /** `without`: además, pasa el libro a «escribir sin escenas». */
  onStart: (without: boolean) => void;
};

// Ocupa el sitio de una hoja vacía: cómo empezar y un botón que lo hace. No se cierra; se va al haber dónde escribir.
export function WelcomeBox({ dict: t, withoutScenes, hasChapters, busy, error, onStart }: WelcomeBoxProps) {
  const titleId = useId();
  const hintId = useId();
  return (
    <section data-welcome aria-labelledby={titleId} className={`${paperClasses} flex flex-col items-start gap-4`}>
      <h2 id={titleId} className="text-lg font-semibold">
        {t.title}
      </h2>
      <ol className="flex list-inside list-decimal flex-col gap-1 text-base">
        <li>{t.chapterStep}</li>
        <li>{t.sceneStep}</li>
        <li>{t.dragStep}</li>
      </ol>
      <div className="flex flex-wrap gap-3">
        <Button
          loading={busy === (withoutScenes ? "without" : "scenes")}
          loadingLabel={t.creating}
          disabled={busy !== null}
          onClick={() => onStart(false)}
        >
          {hasChapters ? t.createScene : t.create}
        </Button>
        {!withoutScenes && (
          <Button
            variant="secondary"
            loading={busy === "without"}
            loadingLabel={t.creating}
            disabled={busy !== null}
            aria-describedby={hintId}
            onClick={() => onStart(true)}
          >
            {t.writeWithout}
          </Button>
        )}
      </div>
      {!withoutScenes && (
        <p id={hintId} className="text-sm text-text-muted">
          {t.writeWithoutHint}
        </p>
      )}
      {error && (
        <p role="alert" className="rounded-control border border-error bg-error-surface p-3 text-base">
          {error}
        </p>
      )}
    </section>
  );
}
