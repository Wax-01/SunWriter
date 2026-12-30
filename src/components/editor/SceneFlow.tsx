"use client";

import { Fragment, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { fill } from "@/i18n/format";
import type { Dictionary } from "@/i18n/dictionaries/es";
import type { ApiError } from "@/i18n/auth-errors";
import { ChapterName } from "../ChapterName";
import { chapterLabels, chapterWords, spokenNumbering, type TitleAlign } from "@/lib/editor/chapter-label";
import { caretFromPoint, type CaretAt } from "@/lib/editor/caret";
import { pagesText, totalWords, type LiveCounts } from "@/lib/editor/pages";
import { manuscriptApi, type DocNode, type Outline, type Project, type SceneMeta } from "@/lib/manuscript/client";
import { Skeleton } from "../Skeleton";
import { DocPreview } from "./DocPreview";
import { useSaverState } from "./SaveStatus";
import { currentRegistry, isSignedOutElsewhere, onSignedOutChange } from "./session";

/** El texto de una escena tal como se leyó, y de qué versión es. */
export type SceneText = { content: DocNode; version: number };

/** Lo que miden igual la hoja y la escena mostrada: al pasar de una a otra el texto no se mueve. */
export const sceneBodyClasses = "-mx-3 min-h-24 rounded-control px-3 py-2";

/** El papel: cada capítulo va en el suyo, con el fondo visible entre ellos. */
export const paperClasses = "rounded-sheet border border-divider bg-sheet px-5 pt-6 pb-10 sm:px-12 sm:pt-10";

/** Se carga lo que está a menos de esta distancia de verse. */
const NEAR = "1000px";
/** Alto aproximado de una escena sin cargar, para que la barra de desplazamiento no salte al llegar el texto. */
const estimatedHeight = (words: number) => `${Math.max(6, Math.ceil(words / 11) * 1.9)}rem`;

export function SceneSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-3">
      <span className="sr-only">{label}</span>
      <Skeleton className="h-5 w-full" />
      <Skeleton className="h-5 w-11/12" />
      <Skeleton className="h-5 w-4/5" />
    </div>
  );
}

/** El formato que el libro da a los títulos de capítulo; sin elegir, como hasta ahora. */
const TITLE_FONTS = {
  serif: "var(--font-sheet-georgia)",
  literata: "var(--font-sheet-literata)",
  geist: "var(--font-sheet-geist)",
  sans: "var(--font-sheet-system)",
} as const;
const TITLE_SIZES = { small: "text-base", normal: "text-lg", large: "text-xl", xlarge: "text-2xl" } as const;
const TITLE_ALIGNS: Record<TitleAlign, string> = { left: "text-left", center: "text-center", right: "text-right" };

function ChapterHeading({ book, name, spoken }: { book: Project; name: string; spoken: string }) {
  const size = book.title_size ? TITLE_SIZES[book.title_size] : "text-lg";
  const align = book.title_align ? TITLE_ALIGNS[book.title_align] : "";
  return (
    <h2
      className={`${size} ${align} font-semibold break-words`}
      style={book.title_font ? { fontFamily: TITLE_FONTS[book.title_font] } : undefined}
    >
      <ChapterName shown={name} spoken={spoken} />
    </h2>
  );
}

type Shared = {
  dict: Dictionary["editor"];
  explain: (error: ApiError) => string;
  onText: (sceneId: string, text: SceneText) => void;
  /** La persona quiere escribir en esa escena. */
  onEnter: (sceneId: string, at: CaretAt) => void;
};

type FlowSceneProps = Shared & {
  scene: SceneMeta;
  known: SceneText | undefined;
  open: boolean;
  /** El título no se ve; sigue para el lector de pantalla, y el botón aparece al recibir el foco. */
  hideTitle: boolean;
  /** Sin escenas: en lugar de su título se ve el nombre del capítulo, y se lee además qué parte es. */
  part: { visible: string; spoken: string } | null;
  /** La hoja (o su aviso) de la escena abierta; null mientras se carga. */
  children: ReactNode;
};

function FlowScene({ scene, known, open, hideTitle, part, children, dict, explain, onText, onEnter }: FlowSceneProps) {
  const root = useRef<HTMLElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);

  // Lo que esta pestaña sabe y el servidor quizá todavía no: el texto recién escrito aquí manda.
  const saver = currentRegistry()?.get(scene.id) ?? null;
  const save = useSaverState(saver);
  const live = currentRegistry()?.newerThan(scene.id, known?.version ?? -1) ?? null;
  // Con la hoja a la vista no hace falta: pedirlo serializa todo el texto.
  const content = open && children ? null : (live?.content() ?? known?.content ?? null);
  const stale = !save.dirty && Math.max(known?.version ?? -1, live?.version() ?? -1) < scene.version;

  useEffect(() => {
    const element = root.current;
    if (!element) return;
    const observer = new IntersectionObserver((entries) => setNear(entries.at(-1)!.isIntersecting), {
      root: element.closest("[data-flow-scroll]"),
      rootMargin: NEAR,
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (open || !near || !stale || error) return;
    let cancelled = false;
    void manuscriptApi.getScene(scene.id).then((result) => {
      if (cancelled) return;
      if (result.ok) onText(scene.id, { content: result.data.content, version: result.data.version });
      else setError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [open, near, stale, error, scene.id, onText]);

  const title = part?.visible ?? (scene.title || dict.structure.untitledScene);
  const spoken = part?.spoken ?? title;
  // Oculto, el título va superpuesto en el hueco que queda encima de la escena (24 px): al verlo con el foco, y al
  // perderlo, el texto no se mueve ni queda tapado.
  const headingClasses = `flex max-w-full items-center rounded-control text-left text-sm ${hideTitle ? "h-6 bg-sheet" : "min-h-9 break-words"}`;
  const heading = <span className={hideTitle ? "truncate" : undefined}>{title}</span>;
  const signedOut = useSyncExternalStore(onSignedOutChange, isSignedOutElsewhere, () => false);
  const troubled = save.dirty && save.status !== "pending" && save.status !== "saving";

  let shown: ReactNode;
  if (open && children) shown = children;
  else if (content) {
    const blocks = content.content ?? [];
    const empty = blocks.every((block) => block.type === "paragraph" && !block.content?.length);
    shown = (
      // Con el teclado se entra por el título, que es un botón, o con las flechas desde la escena vecina.
      <div
        ref={body}
        className={`${sceneBodyClasses} cursor-text`}
        onClick={(event) => {
          if (open || window.getSelection()?.isCollapsed === false) return; // se estaba seleccionando texto para copiarlo
          const text = body.current?.firstElementChild;
          onEnter(scene.id, text && !empty ? caretFromPoint(text, event.clientX, event.clientY) : "start");
        }}
      >
        {empty ? <p className="sheet-text text-text-muted">{dict.sheet.placeholder}</p> : <DocPreview blocks={blocks} />}
      </div>
    );
  } else if (error && !open) {
    shown = (
      <div className="flex flex-col items-start gap-2">
        <p className="text-base">{explain(error)}</p>
        <button type="button" onClick={() => setError(null)} className="min-h-10 rounded-control border border-border bg-sheet px-4">
          {dict.retry}
        </button>
      </div>
    );
  } else {
    shown = (
      <div style={{ minHeight: estimatedHeight(scene.word_count) }}>
        {/* Solo la abierta se anuncia: las demás se cargan al acercarse, sin interrumpir. */}
        {open ? <SceneSkeleton label={dict.sheet.loading} /> : <Skeleton className="h-5 w-11/12" />}
      </div>
    );
  }

  return (
    // `relative`: el título oculto se coloca respecto a su escena.
    <section ref={root} data-flow-scene={scene.id} aria-label={spoken} className="relative flex scroll-mt-4 flex-col gap-1">
      <div className={`flex items-center gap-2 ${hideTitle ? "justify-end" : "justify-between"}`}>
        {/* Transparente y sin atrapar el ratón, pero en su sitio para el teclado y el lector de pantalla. */}
        <h3 className={hideTitle ? "pointer-events-none absolute bottom-full left-0 max-w-full opacity-0 focus-within:pointer-events-auto focus-within:opacity-100" : "min-w-0"}>
          {open ? (
            <span className={`${headingClasses} font-semibold`}>{heading}</span>
          ) : (
            <button
              type="button"
              aria-label={fill(dict.sheet.writeIn, { title: spoken })}
              onClick={() => onEnter(scene.id, "start")}
              className={`${headingClasses} text-text-muted underline-offset-4 hover:text-text hover:underline`}
            >
              {heading}
            </button>
          )}
        </h3>
        {!open && troubled && <span className="shrink-0 text-sm font-medium text-error">{dict.status[signedOut && save.status === "gone" ? "unauthenticated" : save.status]}</span>}
      </div>
      {shown}
    </section>
  );
}

type SceneFlowProps = Shared & {
  outline: Outline;
  openId: string | null;
  texts: Readonly<Record<string, SceneText>>;
  hideTitles: boolean;
  /** Entre escenas va solo un espacio, sin separador. */
  spaceOnly: boolean;
  /** Palabras en vivo de las escenas con texto sin guardar y de la abierta. */
  liveWords: LiveCounts;
  /** El libro se escribe sin escenas: el nombre de cada parte, por el id de su escena. null: con escenas. */
  parts: ReadonlyMap<string, string> | null;
  /** Sin escenas, se quiere escribir en un capítulo que todavía no tiene dónde. */
  onStartChapter: (chapterId: string) => void;
  children: ReactNode;
};

// El libro seguido: todas las escenas en orden de lectura. Solo la abierta tiene editor y autoguardado en marcha; las
// demás son texto, y pasan a ser la abierta al pulsar en ellas.
export function SceneFlow({ outline, openId, texts, hideTitles, spaceOnly, liveWords, parts, onStartChapter, children, ...shared }: SceneFlowProps) {
  const t = shared.dict.structure;
  const names = chapterLabels(outline.chapters, outline.project.chapter_numbering, chapterWords(t));
  const spoken = chapterLabels(outline.chapters, spokenNumbering(outline.project.chapter_numbering), chapterWords(t));
  return outline.chapters.map((chapter) => (
    <section
      key={chapter.id}
      data-flow-chapter={chapter.id}
      aria-label={spoken.get(chapter.id)}
      className={`${paperClasses} flex scroll-mt-4 flex-col gap-6`}
    >
      <div>
        <ChapterHeading book={outline.project} name={names.get(chapter.id)!} spoken={spoken.get(chapter.id)!} />
        {/* Sin `role="status"`: cambia al escribir y no se anuncia. */}
        <p className="text-sm text-text-muted">{pagesText(totalWords(chapter.scenes, liveWords), shared.dict.pages)}</p>
      </div>
      {chapter.scenes.length === 0 && !parts && <p className="text-base text-text-muted">{t.emptyChapter}</p>}
      {chapter.scenes.length === 0 && parts && (
        <button
          type="button"
          aria-label={fill(shared.dict.sheet.writeIn, { title: spoken.get(chapter.id)! })}
          onClick={() => onStartChapter(chapter.id)}
          className={`${sceneBodyClasses} flex cursor-text items-start text-left`}
        >
          <span className="sheet-text text-text-muted">{shared.dict.sheet.placeholder}</span>
        </button>
      )}
      {chapter.scenes.map((scene, index) => (
        <Fragment key={scene.id}>
          {/* Sin títulos, entre escenas va el separador elegido, o su hueco: oculto ocupa lo mismo y nada se mueve.
              Si una escena ya trae uno escrito a mano junto al borde, el CSS lo oculta (globals.css). */}
          {(hideTitles || parts) && index > 0 && (
            <div aria-hidden="true" data-scene-divider className={`sheet-text select-none ${spaceOnly ? "invisible" : ""}`}>
              <hr />
            </div>
          )}
          <FlowScene
            {...shared}
            scene={scene}
            known={texts[scene.id]}
            open={scene.id === openId}
            hideTitle={hideTitles || parts !== null}
            part={parts && { visible: spoken.get(chapter.id)!, spoken: parts.get(scene.id)! }}
          >
            {scene.id === openId ? children : null}
          </FlowScene>
        </Fragment>
      ))}
    </section>
  ));
}
