// Snapvere by Brendigo
import { useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Copy, FolderOpen, Trash2, Video, Play, Share2, Image as ImageIcon } from "lucide-react";
import type { Screenshot } from "../../lib/types";
import { isVideo } from "../../lib/types";
import { useLanguage } from "../../lib/LanguageProvider";
import { formatMediaDate, formatMediaSize } from "../../lib/mediaFormatting";
import { galleryPreviewPaths, type GalleryLayout } from "../../lib/galleryPaging";
import { galleryStatusCopy } from "../../lib/galleryStatusCopy";
import { shareCopy } from "../../lib/shareCapture";
import { ipc } from "../../lib/ipc";
import { canRecoverGalleryPreview } from "../../lib/galleryPaging";

function CapturePreview({ paths, name, video, unavailable, shot, recoverLabel, loadingLabel, failureLabel }: {
  paths: string[]; name: string; video: boolean; unavailable: string;
  shot: Screenshot; recoverLabel: string; loadingLabel: string; failureLabel: string;
}) {
  const [attempt, setAttempt] = useState(0);
  const [recovered, setRecovered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const lock = useRef(false);
  const source = paths[attempt];
  const recover = async () => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const encoded = await ipc.recoverGalleryPreview(shot.id);
      if (encoded.length > 2796204 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Invalid preview");
      setRecovered(encoded);
    } catch {
      setRecovered(null);
      setFailed(true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  if (recovered) return <img src={`data:image/webp;base64,${recovered}`} alt={name}
    className="h-full w-full object-contain" draggable={false} onError={() => { setRecovered(null); setFailed(true); }} />;
  return source ? (
    <img key={source} src={convertFileSrc(source)} alt={name}
      className="h-full w-full object-contain" loading="lazy" decoding="async" draggable={false}
      onError={() => setAttempt(current => current === attempt ? current + 1 : current)} />
  ) : (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted">
      <span role="img" aria-label={unavailable}>{video ? <Video size={24} aria-hidden="true" /> : <ImageIcon size={24} aria-hidden="true" />}</span>
      {failed && <span role="status" className="px-1 text-center text-[10px]">{failureLabel}</span>}
      {canRecoverGalleryPreview(shot.format, shot.sizeBytes) && (
        <button type="button" disabled={busy} onClick={(event) => { event.stopPropagation(); void recover(); }}
          className="pointer-events-auto relative z-[2] rounded-md border border-border bg-elevated px-2 py-1 text-xs focus-visible:ring-2 focus-visible:ring-accent"
          aria-label={recoverLabel} title={recoverLabel}>{busy ? loadingLabel : recoverLabel}</button>
      )}
    </div>
  );
}

export default function CaptureCard({
  shot,
  layout = "grid",
  onOpen,
  onReveal,
  onCopyPath,
  onShare,
  onDelete,
  selected,
  onToggleSelect,
  selectLabel,
}: {
  shot: Screenshot;
  layout?: GalleryLayout;
  onOpen: () => void;
  onReveal: () => void;
  onCopyPath: () => void;
  onShare: () => void;
  onDelete: () => void;
  selected?: boolean;
  onToggleSelect?: () => void;
  selectLabel?: string;
}) {
  const { t, language } = useLanguage();
  const video = isVideo(shot);
  const paths = galleryPreviewPaths(shot.thumbPath, shot.filePath, video);
  const date = formatMediaDate(shot.createdAt, language);
  const galleryText = galleryStatusCopy(language);
  return (
    <article
      role="group"
      aria-label={shot.name}
      className={`snapvere-gallery-card group relative overflow-hidden outline-none transition-all duration-200 hover:shadow-card focus-within:ring-2 focus-within:ring-accent ${layout === "list" ? "snapvere-gallery-card--list" : "hover:-translate-y-0.5"}`}
    >
      {onToggleSelect && (
        <button type="button" onClick={(event) => { event.stopPropagation(); onToggleSelect(); }}
          aria-pressed={!!selected} aria-label={`${selectLabel ?? "Select"}: ${shot.name}`}
          className={`absolute left-2 top-2 z-20 grid h-8 w-8 place-items-center rounded-lg border text-sm font-semibold focus-visible:ring-2 focus-visible:ring-accent ${selected ? "border-accent bg-accent text-black" : "border-white/50 bg-black/70 text-white hover:border-accent"}`}>
          {selected ? "✓" : "+"}
        </button>
      )}
      {/* A real focusable button; utility buttons are siblings, never nested in it. */}
      <button
        type="button"
        onClick={onOpen}
        aria-label={`${t(video ? "Play recording" : "View screenshot")}: ${shot.name}`}
        className="absolute inset-0 z-[1] cursor-pointer rounded-[inherit] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent"
      />
      <div className="snapvere-card-preview pointer-events-none relative aspect-video w-full bg-black/30">
        <CapturePreview key={JSON.stringify(paths)} paths={paths} name={shot.name}
          video={video} unavailable={galleryText.previewUnavailable} shot={shot}
          recoverLabel={galleryText.recoverPreview} loadingLabel={t("Loading…")} failureLabel={galleryText.recoveryFailed} />
        {video && (
          <>
            <div className="pointer-events-none absolute inset-0 grid place-items-center opacity-0 transition-opacity duration-200 group-hover:opacity-100">
              <span className="grid h-11 w-11 place-items-center rounded-full bg-black/65 text-white shadow-card ring-1 ring-white/20 transition-transform duration-200 group-hover:scale-105">
                <Play size={18} fill="currentColor" className="ml-0.5" />
              </span>
            </div>
            <span className="pointer-events-none absolute bottom-1.5 left-1.5 flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 font-mono text-[10px] uppercase text-white">
              <Play size={8} fill="currentColor" />
              {shot.format}
            </span>
          </>
        )}
      </div>
      <div className="snapvere-card-meta pointer-events-none relative min-w-0 px-3 py-2">
        <div className="truncate text-[13px] font-medium" title={shot.name}>{shot.name}</div>
        <div className="font-mono text-[11px] text-muted">
          {shot.width}×{shot.height} · {formatMediaSize(shot.sizeBytes, language)}
        </div>
        <div className="truncate text-[11px] text-muted" title={date}>{date}</div>
        {shot.tags.length > 0 && <div className="truncate text-[11px] text-muted" title={shot.tags.join(", ")}>{shot.tags.join(" · ")}</div>}
      </div>
      <div
        className="snapvere-gallery-card-actions absolute right-2 top-2 z-10 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100"
        onKeyDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReveal();
          }}
          title={t("Show in folder")}
          aria-label={`${t("Show in folder")}: ${shot.name}`}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
        >
          <FolderOpen size={15} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onCopyPath();
          }}
          title={t("Copy file path")}
          aria-label={`${t("Copy file path")}: ${shot.name}`}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75"
        >
          <Copy size={15} />
        </button>
        <button type="button" onClick={(e) => { e.stopPropagation(); onShare(); }}
          title={shareCopy(language).title} aria-label={shareCopy(language).title}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white transition hover:bg-black/75">
          <Share2 size={15} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
          title={t("Delete")}
          aria-label={`${t("Delete")}: ${shot.name}`}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/55 text-white transition hover:bg-danger"
        >
          <Trash2 size={15} />
        </button>
      </div>
    </article>
  );
}
