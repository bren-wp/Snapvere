// Snapvere by Brendigo
import { useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  FileText,
  ExternalLink,
  Pencil,
  FolderOpen,
  Maximize,
  Minimize,
  Trash2,
  X,
} from "lucide-react";
import { ipc } from "../lib/ipc";
import { useLanguage } from "../lib/LanguageProvider";
import { formatMediaSize, formatMediaDate } from "../lib/mediaFormatting";
import { modalFocusWrapIndex, viewerKeyboardShortcut, viewerOwnsShortcut } from "../lib/viewerKeyboard";
import { createViewerFullscreenController } from "../lib/viewerFullscreen";
import type { Screenshot } from "../lib/types";
import ImageStage from "./viewer/ImageStage";
import VideoStage from "./viewer/VideoStage";

/**
 * Preglednik galerije — slika (zoom/pan) ili video (vlastite kontrole) preko
 * glavnog Home radnog prostora. Samo izričito odabran fullscreen prekriva prozor.
 *
 * Tipke: ←/→ prethodna/sljedeća · Esc zatvori · F cijeli zaslon · Del obriši
 *   slika: +/− zoom · 0 prilagodi · 1 = 100 % · Ctrl+C kopiraj
 *   sve datoteke: Ctrl+Shift+C kopiraj putanju
 *   video: Space/K pusti/pauza · J/L ±5 s · M zvuk
 */

type Props = {
  items: Screenshot[];
  id: string;
  active?: boolean;
  onNavigate: (id: string) => void;
  onClose: () => void;
  /** true = obrisano (korisnik potvrdio). */
  onDelete: (s: Screenshot) => Promise<boolean>;
  onToast: (msg: string) => void;
};

const IDLE_MS = 2400;
const fullscreenController = createViewerFullscreenController(on => getCurrentWindow().setFullscreen(on));

/** MP4 ide u <video>; GIF je animirana slika i ide u preglednik slika. */
const playsAsVideo = (s: Screenshot) => s.format === "mp4";

export default function Viewer({ items, id, active = true, onNavigate, onClose, onDelete, onToast }: Props) {
  const { t, language } = useLanguage();
  const index = items.findIndex((s) => s.id === id);
  const shot = index >= 0 ? items[index] : null;
  const prev = index > 0 ? items[index - 1] : null;
  const next = index >= 0 && index < items.length - 1 ? items[index + 1] : null;

  const [fullscreen, setFullscreen] = useState(false);
  const fullscreenSession = useRef<ReturnType<typeof fullscreenController.open> | null>(null);
  const fullscreenPending = useRef(false);
  const [changingFullscreen, setChangingFullscreen] = useState(false);
  const disposed = useRef(false);
  const deletePending = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const editPending = useRef(false);
  const [openingEditor, setOpeningEditor] = useState(false);
  const latestMedia = useRef({ id, items });
  latestMedia.current = { id, items };
  const [playing, setPlaying] = useState(false);
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef<number | undefined>(undefined);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Inline media navigation does not trap focus in the workspace.
  useEffect(() => {
    if (active) dialogRef.current?.focus({ preventScroll: true });
  }, [id, active]);

  // The native deletion refresh can remove the current item before its promise
  // resolves. Let the active operation choose the next item or close once.
  useEffect(() => {
    if (!shot && !deleting) onClose();
  }, [shot, deleting, onClose]);

  const setWindowFullscreen = useCallback(async (on: boolean) => {
    const session = fullscreenSession.current;
    if (!session || fullscreenPending.current || disposed.current) return;
    fullscreenPending.current = true;
    setChangingFullscreen(true);
    try {
      if (await session.set(on) && fullscreenSession.current === session) setFullscreen(on);
    } catch (error) {
      console.error(error);
    } finally {
      if (fullscreenSession.current === session) {
        fullscreenPending.current = false;
        setChangingFullscreen(false);
      }
    }
  }, []);

  useEffect(() => {
    disposed.current = false;
    fullscreenPending.current = false;
    const session = fullscreenController.open();
    fullscreenSession.current = session;
    return () => {
      disposed.current = true;
      fullscreenSession.current = null;
      void session.close().catch(error => console.error(error));
    };
  }, []);

  // A capture can open the integrated editor while a viewer is still mounted.
  // Never leave its hidden workspace owning native fullscreen.
  useEffect(() => {
    if (active) return;
    const session = fullscreenSession.current;
    if (!session) return;
    // Serialize the release even if native fullscreen entry is still pending.
    void session.set(false).then(applied => {
      if (applied && fullscreenSession.current === session) setFullscreen(false);
    }).catch(error => console.error(error));
  }, [active]);

  // Kontrole se sklanjaju dok video svira i miš miruje.
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => setIdle(true), IDLE_MS);
  }, []);
  useEffect(() => {
    wake();
    return () => window.clearTimeout(idleTimer.current);
  }, [wake, id]);
  const chromeHidden = fullscreen && idle && playing && shot?.format === "mp4";

  const remove = useCallback(async () => {
    if (!shot || deletePending.current) return;
    deletePending.current = true;
    setDeleting(true);
    try {
      if (!(await onDelete(shot))) return;
      // Do not reopen an old viewer after navigation or a workspace change.
      if (disposed.current || latestMedia.current.id !== shot.id) return;
      const available = latestMedia.current.items;
      const neighbour = [next, prev].find(candidate =>
        candidate && available.some(item => item.id === candidate.id));
      if (neighbour) onNavigate(neighbour.id);
      else onClose();
    } finally {
      deletePending.current = false;
      if (!disposed.current) setDeleting(false);
    }
  }, [shot, next, prev, onDelete, onNavigate, onClose]);

  const copy = useCallback(async () => {
    if (!shot || playsAsVideo(shot)) return;
    try {
      await ipc.copyMediaImage(shot.id);
      onToast(t("Copied to clipboard"));
    } catch (e) {
      onToast(String(e));
    }
  }, [shot, onToast, t]);

  const copyPath = useCallback(async () => {
    if (!shot) return;
    try {
      await ipc.copyMediaPath(shot.id);
      onToast(t("File path copied"));
    } catch (error) {
      onToast(`${t("Copy file path")}: ${String(error)}`);
    }
  }, [shot, onToast, t]);

  const editImage = async () => {
    if (!active || !shot || shot.format !== "png" || fullscreen || fullscreenPending.current ||
        deletePending.current || editPending.current) return;
    editPending.current = true;
    setOpeningEditor(true);
    try {
      await ipc.openGalleryEditor(shot.id);
    } catch (error) {
      onToast(String(error));
    } finally {
      editPending.current = false;
      if (!disposed.current) setOpeningEditor(false);
    }
  };

  const run = useCallback(
    (fn: (id: string) => Promise<void>) => async () => {
      if (!shot) return;
      try {
        await fn(shot.id);
      } catch (e) {
        onToast(String(e));
      }
    },
    [shot, onToast],
  );

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      // Focused sliders own their arrow/home/end keys; never navigate away
      // from a recording while the user is scrubbing its timeline.
      if (!viewerOwnsShortcut(e.target, e.key)) return;
      if (e.defaultPrevented || (!fullscreen && !(e.target instanceof Node && dialogRef.current?.contains(e.target)))) return;
      const action = viewerKeyboardShortcut(
        e.key, e.ctrlKey, e.metaKey, e.altKey, e.shiftKey,
        shot?.format === "mp4",
      );
      if (!action) return;
      if (editPending.current) { e.preventDefault(); return; }
      if (action === "previous" && !prev) return;
      if (action === "next" && !next) return;
      e.preventDefault();
      switch (action) {
        case "escape":
          if (fullscreen) void setWindowFullscreen(false);
          else onClose();
          break;
        case "previous": if (prev) onNavigate(prev.id); break;
        case "next": if (next) onNavigate(next.id); break;
        case "fullscreen": void setWindowFullscreen(!fullscreen); break;
        case "delete": void remove(); break;
        case "copy-path": void copyPath(); break;
        case "copy-image": void copy(); break;
      }
      wake();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, prev, next, shot?.format, fullscreen, onClose, onNavigate, setWindowFullscreen, remove, copy, copyPath, wake]);

  if (!shot) return null;
  const video = playsAsVideo(shot);

  return (
    <div
      className={`viewer flex flex-col ${fullscreen ? "fixed inset-0 z-40 bg-[#0a0a0b]" : "snapvere-media-workspace relative"} ${chromeHidden ? "cursor-none" : ""}`}
      onMouseMove={wake}
      onFocusCapture={wake}
      ref={dialogRef}
      role={fullscreen ? "dialog" : "region"}
      aria-modal={fullscreen || undefined}
      aria-label={shot.name}
      tabIndex={-1}
      onKeyDownCapture={(event) => {
        if (!fullscreen || event.key !== "Tab") return;
        wake();
        const root = dialogRef.current;
        if (!root) return;
        const controls = Array.from(root.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        )).filter((element) => element.tabIndex >= 0 && !element.matches(":disabled") &&
          !element.closest("[inert], [hidden]") && element.getClientRects().length > 0 &&
          getComputedStyle(element).visibility === "visible");
        if (controls.length === 0) {
          event.preventDefault();
          root.focus({ preventScroll: true });
          return;
        }
        const current = controls.indexOf(document.activeElement as HTMLElement);
        const wrap = modalFocusWrapIndex(current, controls.length, event.shiftKey);
        if (wrap !== null) {
          event.preventDefault();
          controls[wrap].focus({ preventScroll: true });
        }
      }}
    >
      {/* gornja traka */}
      <header
        className={`${fullscreen ? "absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/70 to-transparent pb-6" : "snapvere-media-toolbar relative shrink-0 border-b border-border bg-elevated pb-3"} flex flex-wrap items-center gap-3 px-4 pt-3 transition-opacity duration-300 ${
          chromeHidden ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{shot.name}</div>
          <div className="truncate font-mono text-[11px] text-muted">
            {shot.format.toUpperCase()} · {shot.width}×{shot.height} · {formatMediaSize(shot.sizeBytes, language)} ·{" "}
            {formatMediaDate(shot.createdAt, language)}
          </div>
        </div>

        {items.length > 1 && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
            {index + 1} / {items.length}
          </span>
        )}

        <div className="lg lg-bar shrink-0">
          {shot.format === "png" && !fullscreen && (
            <button type="button" className="lg-btn" title={t("Image editor")} aria-label={t("Image editor")}
              disabled={openingEditor || deleting || changingFullscreen} aria-busy={openingEditor}
              onClick={() => void editImage()}><Pencil size={16} aria-hidden="true" /></button>
          )}
          {!video && (
            <button className="lg-btn" title={`${t("Copy image")} (Ctrl+C)`} aria-label={t("Copy image")} onClick={copy}>
              <Copy size={16} />
            </button>
          )}
          <button className="lg-btn" title={`${t("Copy file path")} (Ctrl+Shift+C)`} aria-label={t("Copy file path")} onClick={() => void copyPath()}>
            <FileText size={16} />
          </button>
          <button className="lg-btn" title={t("Show in folder")} aria-label={t("Show in folder")} onClick={run(ipc.revealMedia)}>
            <FolderOpen size={16} />
          </button>
          <button className="lg-btn" title={t("Open in default app")} aria-label={t("Open in default app")} onClick={run(ipc.openMedia)}>
            <ExternalLink size={16} />
          </button>
          <span className="lg-sep" />
          <button
            className="lg-btn"
            title={`${t(fullscreen ? "Exit full screen" : "Full screen")} (F)`}
            aria-label={t(fullscreen ? "Exit full screen" : "Full screen")}
            disabled={changingFullscreen}
            aria-busy={changingFullscreen}
            onClick={() => void setWindowFullscreen(!fullscreen)}
          >
            {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
          </button>
          <button className="lg-btn hover:!bg-danger/80 disabled:opacity-40" title={`${t("Delete")} (Del)`} aria-label={t("Delete")} disabled={deleting} aria-busy={deleting} onClick={() => void remove()}>
            <Trash2 size={16} />
          </button>
        </div>

        <button
          className="lg grid h-10 w-10 shrink-0 place-items-center !rounded-full transition hover:brightness-125 active:scale-95"
          title={`${t("Close")} (Esc)`} aria-label={t("Close")}
          onClick={onClose}
        >
          <X size={18} />
        </button>
      </header>

      {/* scena */}
      <div className={`relative min-h-0 flex-1 ${fullscreen ? "" : "snapvere-media-stage"}`}>
        {video ? (
          <VideoStage
            key={shot.id}
            shot={shot}
            active={active}
            chromeHidden={chromeHidden}
            onPlayingChange={setPlaying}
            onToggleFullscreen={() => void setWindowFullscreen(!fullscreen)}
            onOpenExternal={run(ipc.openMedia)}
          />
        ) : (
          <ImageStage key={shot.id} shot={shot} chromeHidden={chromeHidden} onOpenExternal={run(ipc.openMedia)} />
        )}

        {prev && (
          <NavButton side="left" hidden={chromeHidden} onClick={() => onNavigate(prev.id)} />
        )}
        {next && (
          <NavButton side="right" hidden={chromeHidden} onClick={() => onNavigate(next.id)} />
        )}
      </div>
    </div>
  );
}

function NavButton({ side, hidden, onClick }: { side: "left" | "right"; hidden: boolean; onClick: () => void }) {
  const { t } = useLanguage();
  const Icon = side === "left" ? ChevronLeft : ChevronRight;
  return (
    <div
      className={`absolute top-1/2 z-10 -translate-y-1/2 transition-opacity duration-300 ${
        side === "left" ? "left-4" : "right-4"
      } ${hidden ? "pointer-events-none opacity-0" : "opacity-100"}`}
    >
      <button
        onClick={onClick}
        title={`${t(side === "left" ? "Previous" : "Next")} (${side === "left" ? "←" : "→"})`}
        aria-label={t(side === "left" ? "Previous" : "Next")}
        className="lg grid h-11 w-11 place-items-center !rounded-full transition hover:brightness-125 active:scale-95"
      >
        <Icon size={20} />
      </button>
    </div>
  );
}

