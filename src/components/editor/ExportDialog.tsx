"use client";

import { useEffect, useId, useLayoutEffect, useRef } from "react";
import { X } from "@phosphor-icons/react/ssr";
import { locales, type Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateExportError } from "@/i18n/export-errors";
import { fill, formatDayTime } from "@/i18n/format";
import type { ExportFormat, ExportOptions } from "@/lib/exports/client";
import { isActive, latestOf, previousOf, type TrackedJob, type TrackerState } from "@/lib/exports/tracker";
import { Button } from "../Button";

export const FORMATS: readonly ExportFormat[] = ["docx", "pdf"];
/** Los nombres de los formatos se escriben igual en todos los idiomas. */
export const formatName = (format: ExportFormat) => format.toUpperCase();

/** En qué está una exportación, en una frase: la que se ve y la que se anuncia. */
export function jobStatus(job: TrackedJob, dict: Dictionary["editor"]["export"], errors: Dictionary["errors"], lang: Locale) {
  if (job.unavailable) return errors.export.export_expired;
  if (job.status === "failed") return translateExportError(errors, { code: job.error?.code ?? "unknown" }, lang);
  if (job.status === "done") return dict.ready;
  if (job.follow === "stopped") return dict.stopped;
  if (job.follow === "slow") return dict.slow;
  return job.status === "processing" ? dict.processing : dict.pending;
}

/** Cambia de texto solo cuando algo cambia: consultar otra vez y ver lo mismo no se vuelve a anunciar. */
export function Announcer({ messages }: { messages: readonly { key: string; text: string }[] }) {
  return (
    <div role="status" aria-live="polite" className="sr-only">
      {messages.map((m) => (
        <p key={m.key}>{m.text}</p>
      ))}
    </div>
  );
}

type ExportDialogProps = {
  open: boolean;
  lang: Locale;
  dict: Dictionary["editor"]["export"];
  errors: Dictionary["errors"];
  languageNames: Dictionary["nav"]["languageNames"];
  authorName: string;
  /** Ninguna escena tiene palabras. */
  emptyBook: boolean;
  options: ExportOptions;
  onOptions: (options: ExportOptions) => void;
  state: TrackerState;
  /** Guardando lo pendiente antes de pedirla. */
  saving: boolean;
  /** Lo que se quiso exportar con cambios que no se pudieron guardar. */
  unsaved: ExportOptions | null;
  requestError: string | null;
  downloading: ReadonlySet<string>;
  /** La que se está comprobando a mano, y lo que dijo la última comprobación si nada cambió. */
  checking: string | null;
  checked: { id: string; message: string } | null;
  downloadError: { id: string; message: string } | null;
  announcements: readonly { key: string; text: string }[];
  onExport: (options: ExportOptions) => void;
  onExportAnyway: (options: ExportOptions) => void;
  onDownload: (job: TrackedJob) => void;
  onCheck: (id: string) => void;
  onReload: () => void;
  onClose: () => void;
};

// Diálogo nativo modal, como ConfirmDialog: atrapa el foco y se cierra con Escape.
export function ExportDialog(props: ExportDialogProps) {
  const { open, lang, dict: t, errors, options, state, saving, unsaved, onClose } = props;
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const formatGroup = useId();
  const localeId = useId();
  const localeHintId = useId();
  const pdfId = useId();
  const unsavedId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      // Abierto desde un aviso, la elección pendiente puede quedar fuera de la vista: el foco va a ella.
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useLayoutEffect(() => {
    const dialog = ref.current;
    return () => dialog?.close();
  }, []);

  const busy = saving || state.requesting;

  function row(job: TrackedJob, heading: string) {
    const waiting = isActive(job);
    return (
      <div key={job.id} className="flex flex-col items-start gap-2">
        <h4 className="text-base font-semibold">{heading}</h4>
        <p className="text-sm text-text-muted">{fill(t.requestedAt, { when: formatDayTime(new Date(job.createdAt), lang) })}</p>
        <p className="text-base">{jobStatus(job, t, errors, lang)}</p>
        {job.downloadable && job.expiresAt && (
          <p className="text-sm text-text-muted">{fill(t.availableUntil, { when: formatDayTime(new Date(job.expiresAt), lang) })}</p>
        )}
        {props.downloadError?.id === job.id && !job.unavailable && (
          <p className="rounded-control border border-error bg-error-surface p-3 text-base">{props.downloadError.message}</p>
        )}
        {job.downloadable && (
          // Sin `disabled` mientras descarga: el foco se quedaría sin sitio.
          <Button variant="secondary" aria-busy={props.downloading.has(job.id) || undefined} onClick={() => props.onDownload(job)}>
            {props.downloading.has(job.id) ? t.downloading : t.download}
          </Button>
        )}
        {waiting && job.follow === "stopped" && (
          <>
            {props.checked?.id === job.id && <p className="text-sm text-text-muted">{props.checked.message}</p>}
            <Button variant="secondary" aria-busy={props.checking === job.id || undefined} onClick={() => props.onCheck(job.id)}>
              {props.checking === job.id ? t.checking : t.checkNow}
            </Button>
          </>
        )}
        {(job.unavailable || job.status === "failed") && (
          <Button
            variant="secondary"
            aria-busy={busy || undefined}
            onClick={() => props.onExport({ format: job.format, locale: job.locale, includeAuthor: job.includeAuthor })}
          >
            {t.again}
          </Button>
        )}
      </div>
    );
  }

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // Chrome puede cerrarlo sin preguntar (Escape dos veces): el estado lo sigue.
      onClose={onClose}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] overflow-y-auto rounded-sheet border border-border bg-sheet p-4 text-text backdrop:bg-black/50 sm:p-6"
    >
      {/* Siempre montada: lo que ya decía al abrirse no se anuncia, sus cambios sí. */}
      <Announcer messages={props.announcements} />
      {open && (
        <div className="flex flex-col gap-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id={titleId} className="text-lg font-semibold">
              {t.title}
            </h2>
            <button type="button" onClick={onClose} aria-label={t.close} className="inline-flex size-9 shrink-0 items-center justify-center rounded-control hover:bg-surface">
              <X aria-hidden="true" size={18} />
            </button>
          </div>

          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              props.onExport(options);
            }}
          >
            <fieldset className="flex flex-col gap-1">
              <legend className="text-sm font-medium">{t.formatLabel}</legend>
              {FORMATS.map((format) => (
                <label key={format} className="flex min-h-9 items-center gap-2 text-base">
                  <input
                    type="radio"
                    name={formatGroup}
                    checked={options.format === format}
                    onChange={() => props.onOptions({ ...options, format })}
                    aria-describedby={format === "pdf" && options.format === "pdf" ? pdfId : undefined}
                  />
                  <span>
                    {formatName(format)} <span className="text-sm text-text-muted">{format === "docx" ? t.docxHint : t.pdfHint}</span>
                  </span>
                </label>
              ))}
              {options.format === "pdf" && (
                <p id={pdfId} className="text-sm text-text-muted">
                  {t.pdfCharacters}
                </p>
              )}
            </fieldset>

            <div className="flex flex-col gap-1">
              <label htmlFor={localeId} className="text-sm font-medium">
                {t.localeLabel}
              </label>
              <select
                id={localeId}
                value={options.locale}
                onChange={(event) => props.onOptions({ ...options, locale: event.target.value as Locale })}
                aria-describedby={localeHintId}
                className="min-h-10 self-start rounded-control border border-border bg-sheet px-2 text-base"
              >
                {locales.map((locale) => (
                  <option key={locale} value={locale}>
                    {props.languageNames[locale]}
                  </option>
                ))}
              </select>
              <p id={localeHintId} className="text-sm text-text-muted">
                {t.localeHint}
              </p>
            </div>

            <label className="flex min-h-9 items-center gap-2 text-base">
              <input
                type="checkbox"
                checked={options.includeAuthor}
                onChange={(event) => props.onOptions({ ...options, includeAuthor: event.target.checked })}
              />
              <span className="min-w-0 break-words">{fill(t.includeAuthor, { name: props.authorName })}</span>
            </label>

            {props.emptyBook && <p className="rounded-control border border-border bg-surface p-3 text-base">{t.emptyBook}</p>}

            {props.requestError && (
              <p className="rounded-control border border-error bg-error-surface p-3 text-base">{props.requestError}</p>
            )}

            {unsaved ? (
              <div className="flex flex-col gap-3 rounded-control border border-error bg-error-surface p-3">
                <p id={unsavedId} className="text-base">
                  {t.unsaved}
                </p>
                <div className="flex flex-wrap justify-end gap-3">
                  <Button variant="secondary" onClick={onClose} aria-describedby={unsavedId} autoFocus data-autofocus>
                    {t.cancel}
                  </Button>
                  <Button
                    onClick={(event) => {
                      const form = event.currentTarget.form;
                      props.onExportAnyway(unsaved);
                      // Este botón desaparece: el foco pasa al de enviar, cuando ya esté.
                      requestAnimationFrame(() => form?.querySelector<HTMLElement>('[type="submit"]')?.focus());
                    }}
                    aria-describedby={unsavedId}
                  >
                    {t.anyway}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="submit" className="self-end" aria-busy={busy || undefined}>
                {saving ? t.saving : state.requesting ? t.requesting : t.submit}
              </Button>
            )}
          </form>

          {/* Sin nada que contar no se dibuja ni la línea que lo separa. */}
          <div className="flex flex-col gap-3 border-t border-divider pt-4 empty:hidden">
            {state.history === "loading" && <p className="text-base text-text-muted">{t.loading}</p>}
            {typeof state.history === "object" && (
              <div className="flex flex-col items-start gap-2">
                <p className="text-base">{translateExportError(errors, state.history, lang)}</p>
                <Button variant="secondary" onClick={props.onReload}>
                  {t.reload}
                </Button>
              </div>
            )}
            {state.checkError && (
              <p className="rounded-control border border-error bg-error-surface p-3 text-base">
                {translateExportError(errors, state.checkError, lang)}
              </p>
            )}
            {state.jobs.length > 0 && (
              <>
                <h3 className="text-sm font-medium">{t.listTitle}</h3>
                {FORMATS.map((format) => {
                  const latest = latestOf(state.jobs, format);
                  const previous = previousOf(state.jobs, format);
                  if (!latest) return null;
                  return (
                    <div key={format} className="flex flex-col gap-3 border-b border-divider pb-3 last:border-b-0 last:pb-0">
                      {row(latest, formatName(format))}
                      {previous && row(previous, `${formatName(format)}: ${t.previous}`)}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
