"use client";

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, useSyncExternalStore, type Ref } from "react";
import { Export, HourglassMedium } from "@phosphor-icons/react/ssr";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { translateExportError } from "@/i18n/export-errors";
import { fill } from "@/i18n/format";
import { exportsApi, type ExportOptions } from "@/lib/exports/client";
import { createExportTracker, isActive, latestOf, type TrackedJob } from "@/lib/exports/tracker";
import { Toast } from "../Toast";
import { Announcer, ExportDialog, formatName, FORMATS, jobStatus } from "./ExportDialog";

/** Para abrirlo desde fuera (el menú de las pantallas estrechas). `from` recibe el foco al cerrar. */
export type ExportHandle = { open: (from: HTMLElement | null) => void };

type ExportControlProps = {
  ref?: Ref<ExportHandle>;
  projectId: string;
  lang: Locale;
  dict: Dictionary["editor"]["export"];
  errors: Dictionary["errors"];
  languageNames: Dictionary["nav"]["languageNames"];
  authorName: string;
  emptyBook: boolean;
  /** Guarda lo pendiente de esta pestaña. false: algo no se pudo. */
  savePending: () => Promise<boolean>;
  /** Hay otro aviso en el mismo sitio: el de aquí espera. */
  toastBlocked: boolean;
  /** Adónde va el foco si el sitio desde el que se abrió ya no se ve. */
  fallbackFocus: () => HTMLElement | null;
  onActiveChange: (active: boolean) => void;
};

/** Guarda el archivo sin abrir otra pestaña. */
function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  // El navegador lee la dirección después del clic.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const shown = (element: HTMLElement | null) => Boolean(element?.isConnected && element.getClientRects().length > 0);

// El botón de la barra, el diálogo, el aviso al terminar y lo que se anuncia. La lógica está en src/lib/exports/.
export function ExportControl(props: ExportControlProps) {
  const { ref, lang, dict: t, errors, fallbackFocus, onActiveChange } = props;
  const [tracker] = useState(() => createExportTracker({ api: exportsApi }, props.projectId));
  const state = useSyncExternalStore(tracker.subscribe, tracker.getState, tracker.getState);
  const [open, setOpen] = useState(false);
  const [options, setOptions] = useState<ExportOptions>({ format: "docx", locale: lang, includeAuthor: false });
  const [saving, setSaving] = useState(false);
  const [unsaved, setUnsaved] = useState<ExportOptions | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<ReadonlySet<string>>(new Set());
  const [checking, setChecking] = useState<string | null>(null);
  const [checked, setChecked] = useState<{ id: string; message: string } | null>(null);
  /** Lo que salió mal con el diálogo cerrado. */
  const [alert, setAlert] = useState<{ turn: number; message: string } | null>(null);
  const [downloadError, setDownloadError] = useState<{ id: string; message: string } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  /** Cómo está el diálogo cuando llega una respuesta, no cuando se pulsó. */
  const openNow = useRef(false);
  /** Cambia al salir de la página: lo que se estaba guardando ya no pide nada. */
  const turn = useRef(0);
  const alerts = useRef(0);
  const savingNow = useRef(false);
  const downloadingNow = useRef(new Set<string>());
  const checkingNow = useRef(false);

  // Next conserva oculta la página al salir: se deja de consultar, y al volver se pide la lista otra vez.
  useEffect(() => {
    const onVisibility = () => tracker.setVisible(document.visibilityState === "visible");
    onVisibility();
    tracker.start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      tracker.stop();
    };
  }, [tracker]);

  function openDialog(from: HTMLElement | null) {
    returnTo.current = from;
    openNow.current = true;
    setAlert(null); // lo que decía se ve dentro
    setOpen(true);
    if (typeof state.history === "object") void tracker.recover();
  }

  /** Cerrar no cancela nada en marcha: se cierra para seguir escribiendo. */
  function close() {
    openNow.current = false;
    setUnsaved(null); // con la elección a la vista, cerrar es cancelar
    setOpen(false);
  }

  /** Con el diálogo abierto ya se ve dentro; cerrado, hace falta un aviso. Nunca se abre solo. */
  function warn(message: string, format: TrackedJob["format"]) {
    if (!openNow.current) setAlert({ turn: ++alerts.current, message: fill(message, { format: formatName(format) }) });
  }

  useImperativeHandle(ref, () => ({ open: openDialog }));

  useLayoutEffect(
    () => () => {
      turn.current++;
      savingNow.current = false;
      returnTo.current = null;
      openNow.current = false;
      setAlert(null);
      setSaving(false);
      setUnsaved(null);
      setOpen(false);
    },
    [],
  );

  // El diálogo ya se cerró (su efecto va antes): el foco vuelve a donde se abrió.
  useEffect(() => {
    if (open || !returnTo.current) return;
    const target = shown(returnTo.current) ? returnTo.current : fallbackFocus();
    returnTo.current = null;
    target?.focus();
  }, [open, fallbackFocus]);

  async function send(wanted: ExportOptions) {
    setUnsaved(null);
    setRequestError(null);
    setAlert(null);
    const result = await tracker.request(wanted);
    if (result.ok) return;
    setRequestError(translateExportError(errors, result.error, lang));
    warn(t.failedNotice, wanted.format);
  }

  async function start(wanted: ExportOptions) {
    if (savingNow.current || tracker.getState().requesting) return;
    const mine = ++turn.current;
    savingNow.current = true;
    setSaving(true);
    setUnsaved(null);
    setRequestError(null);
    setAlert(null);
    const saved = await props.savePending().catch(() => false);
    if (mine !== turn.current) return;
    savingNow.current = false;
    setSaving(false);
    if (saved) return send(wanted);
    setUnsaved(wanted);
    warn(t.unsavedNotice, wanted.format);
  }

  async function download(job: TrackedJob) {
    if (downloadingNow.current.has(job.id)) return;
    downloadingNow.current.add(job.id);
    setDownloading(new Set(downloadingNow.current));
    setDownloadError((last) => (last?.id === job.id ? null : last));
    const result = await tracker.download(job.id);
    downloadingNow.current.delete(job.id);
    setDownloading(new Set(downloadingNow.current));
    if (result.ok) return saveFile(result.data.blob, result.data.fileName ?? `${job.format}.${job.format}`);
    // Vencida o ya borrada (410 o 404) se explican igual.
    const gone = result.error.status === 410 || result.error.status === 404;
    setDownloadError({ id: job.id, message: gone ? errors.export.export_expired : translateExportError(errors, result.error, lang) });
    warn(t.downloadFailedNotice, job.format);
  }

  async function check(id: string) {
    if (checkingNow.current) return;
    checkingNow.current = true;
    setChecking(id);
    setChecked(null);
    await tracker.checkNow(id);
    checkingNow.current = false;
    setChecking(null);
    const { jobs, checkError } = tracker.getState();
    const job = jobs.find((j) => j.id === id);
    if (!job || !isActive(job) || checkError) return;
    const time = new Intl.DateTimeFormat(lang, { timeStyle: "medium" }).format(new Date());
    setChecked({ id, message: fill(t.checkedAt, { time }) });
  }

  // Desde que se pide, no solo cuando el servidor ya la tiene.
  const active = saving || state.requesting || FORMATS.some((format) => {
    const latest = latestOf(state.jobs, format);
    return latest !== undefined && isActive(latest);
  });
  useEffect(() => onActiveChange(active), [active, onActiveChange]);

  // Con el diálogo abierto el estado ya está a la vista: no queda aviso para después.
  useEffect(() => {
    if (open) state.notices.forEach((id) => tracker.dismissNotice(id));
  }, [open, state.notices, tracker]);

  const announcements = [
    ...FORMATS.flatMap((format) => {
      const job = latestOf(state.jobs, format);
      return job?.followed ? [{ key: format, text: `${formatName(format)}: ${jobStatus(job, t, errors, lang)}` }] : [];
    }),
    ...(state.checkError ? [{ key: "check", text: translateExportError(errors, state.checkError, lang) }] : []),
    ...(requestError ? [{ key: "request", text: requestError }] : []),
    // Si la fila ya se anuncia como no disponible, no se dice dos veces.
    ...(downloadError && !state.jobs.some((j) => j.id === downloadError.id && j.followed && j.unavailable)
      ? [{ key: "download", text: downloadError.message }]
      : []),
    ...(downloading.size > 0 ? [{ key: "downloading", text: t.downloading }] : []),
    ...(checked && state.jobs.some((j) => j.id === checked.id && isActive(j)) ? [{ key: "checked", text: checked.message }] : []),
    ...(unsaved ? [{ key: "unsaved", text: t.unsaved }] : []),
  ];

  const noticeId = state.notices[0];
  const notice = noticeId ? state.jobs.find((j) => j.id === noticeId) : undefined;
  const ready = notice?.status === "done" && !notice.unavailable;
  const Icon = active ? HourglassMedium : Export;

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => openDialog(button.current)}
        aria-haspopup="dialog"
        aria-label={active ? t.buttonBusy : t.button}
        title={active ? t.buttonBusy : t.button}
        className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center gap-1.5 rounded-control text-sm hover:bg-sheet active:bg-divider max-md:hidden lg:px-2"
      >
        <Icon aria-hidden="true" size={18} className={active ? "text-accent" : undefined} />
        <span aria-hidden="true" className="heading-title max-lg:hidden">
          {t.button}
        </span>
      </button>

      {/* Con el diálogo abierto esta queda inerte, y anuncia la de dentro. */}
      <Announcer messages={announcements} />

      <ExportDialog
        open={open}
        lang={lang}
        dict={t}
        errors={errors}
        languageNames={props.languageNames}
        authorName={props.authorName}
        emptyBook={props.emptyBook}
        options={options}
        onOptions={(next) => {
          setOptions(next);
          setRequestError(null);
          setUnsaved(null);
        }}
        state={state}
        saving={saving}
        unsaved={unsaved}
        requestError={requestError}
        downloading={downloading}
        downloadError={downloadError}
        checking={checking}
        checked={checked}
        announcements={announcements}
        onExport={(wanted) => void start(wanted)}
        onExportAnyway={(wanted) => void send(wanted)}
        onDownload={(job) => void download(job)}
        onCheck={(id) => void check(id)}
        onReload={() => void tracker.recover()}
        onClose={close}
      />

      {alert && !open && !props.toastBlocked && (
        <Toast
          key={`alert-${alert.turn}`}
          takeFocus={false}
          message={alert.message}
          actionLabel={t.details}
          dismissLabel={t.close}
          onAction={() => openDialog(button.current)}
          onDismiss={() => setAlert(null)}
        />
      )}

      {!alert && notice && !open && !props.toastBlocked && (
        <Toast
          key={notice.id}
          takeFocus={false}
          message={fill(ready ? t.doneNotice : t.failedNotice, { format: formatName(notice.format) })}
          actionLabel={!ready ? t.details : downloading.has(notice.id) ? t.downloading : t.download}
          dismissLabel={t.close}
          // Mientras descarga, el aviso se queda diciéndolo.
          hold={downloading.has(notice.id)}
          onAction={() => {
            // Un segundo clic no lo cierra a mitad de la descarga.
            if (downloadingNow.current.has(notice.id)) return;
            if (ready) return void download(notice).finally(() => tracker.dismissNotice(notice.id));
            tracker.dismissNotice(notice.id);
            openDialog(button.current);
          }}
          onDismiss={() => tracker.dismissNotice(notice.id)}
        />
      )}
    </>
  );
}
