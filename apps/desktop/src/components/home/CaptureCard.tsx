// Snapvere by Brendigo
import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { MoreHorizontal, Video, Play, Star, Grip, Image as ImageIcon } from "lucide-react";
import { dragCopy } from "../../lib/dragCopy";
import type { Screenshot } from "../../lib/types";
import { isVideo } from "../../lib/types";
import { useLanguage } from "../../lib/LanguageProvider";
import { formatMediaDate, formatMediaSize } from "../../lib/mediaFormatting";
import { canRecoverGalleryPreview, galleryPreviewPaths, isFavoriteMedia, userMediaTags, type GalleryLayout } from "../../lib/galleryPaging";
import { previewRecoveryQueue } from "../../lib/previewRecoveryQueue";
import { galleryStatusCopy } from "../../lib/galleryStatusCopy";
import { mediaActionsCopy } from "../../lib/mediaActionsCopy";
import { ipc } from "../../lib/ipc";

function CapturePreview({ paths, name, video, unavailable, shot, recoverLabel, loadingLabel, failureLabel, nativeMp4 }: {
  paths: string[]; name: string; video: boolean; unavailable: string;
  shot: Screenshot; recoverLabel: string; loadingLabel: string; failureLabel: string; nativeMp4: boolean;
}) {
  const [attempt, setAttempt] = useState(0);
  const [recovered, setRecovered] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const fallback = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const source = paths[attempt];
  const eligible = canRecoverGalleryPreview(shot.format, shot.sizeBytes, nativeMp4);
  const recover = useCallback(async () => {
    if (request.current || !eligible) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setFailed(false);
    try {
      const encoded = await previewRecoveryQueue.run(
        () => ipc.recoverGalleryPreview(shot.id), controller.signal,
      );
      if (controller.signal.aborted) return;
      if (encoded.length > 2796204 || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) throw new Error("Invalid preview");
      setRecovered(encoded);
    } catch {
      if (!controller.signal.aborted) {
        setRecovered(null);
        setFailed(true);
      }
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }, [eligible, shot.id]);
  useEffect(() => () => {
    request.current?.abort();
    request.current = null;
  }, []);
  // Samo vidljive kartice bez dostupne slike pokreću jedan automatski pokušaj.
  useEffect(() => {
    const target = fallback.current;
    if (source || recovered || failed || !eligible || !target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer.disconnect();
        void recover();
      }
    });
    observer.observe(target);
    return () => observer.disconnect();
  }, [source, recovered, failed, eligible, recover]);
  if (recovered) return <img src={`data:image/webp;base64,${recovered}`} alt={name}
    className="h-full w-full object-contain" draggable={false} onError={() => { setRecovered(null); setFailed(true); }} />;
  return source ? (
    <img key={source} src={convertFileSrc(source)} alt={name}
      className="h-full w-full object-contain" loading="lazy" decoding="async" draggable={false}
      onError={() => setAttempt(current => current === attempt ? current + 1 : current)} />
  ) : (
    <div ref={fallback} className="flex h-full w-full flex-col items-center justify-center gap-1 text-muted">
      <span role="img" aria-label={unavailable}>{video ? <Video size={24} aria-hidden="true" /> : <ImageIcon size={24} aria-hidden="true" />}</span>
      {failed && <span role="status" className="px-1 text-center text-[10px]">{failureLabel}</span>}
      {eligible && (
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
  nativeMp4 = false,
  onOpen,
  onOpenMenu,
  onDragOut,
  onFavorite,
  selected,
  onToggleSelect,
  selectLabel,
}: {
  shot: Screenshot;
  layout?: GalleryLayout;
  nativeMp4?: boolean;
  onOpen: () => void;
  onOpenMenu: () => void;
  onDragOut?: () => Promise<void>;
  onFavorite: (favorite: boolean) => Promise<void>;
  selected?: boolean;
  onToggleSelect?: () => void;
  selectLabel?: string;
}) {
  const { t, language } = useLanguage();
  const video = isVideo(shot);
  const paths = galleryPreviewPaths(shot.thumbPath, shot.filePath, video);
  const date = formatMediaDate(shot.createdAt, language);
  const galleryText = galleryStatusCopy(language);
  const properties = mediaActionsCopy(language);
  const favorite = isFavoriteMedia(shot.tags);
  const tags = userMediaTags(shot.tags);
  const favoriteLock = useRef(false);
  const dragOrigin = useRef<{ id: number; x: number; y: number } | null>(null);
  const dragLock = useRef(false);
  const dragLabel = dragCopy(language).out;
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const favoriteLabel = favorite ? galleryText.removeFavorite : galleryText.addFavorite;
  return (
    <article
      role="group"
      aria-label={shot.name}
      onContextMenu={event => { event.preventDefault(); onOpenMenu(); }}
      onKeyDown={event => {
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          event.preventDefault(); event.stopPropagation(); onOpenMenu();
        }
      }}
      className={`snapvere-gallery-card group relative overflow-hidden outline-none transition-all duration-200 hover:shadow-card focus-within:ring-2 focus-within:ring-accent ${layout === "grid" ? "hover:-translate-y-0.5" : "snapvere-gallery-card--list"}`}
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
        <CapturePreview key={JSON.stringify([shot.id, shot.sizeBytes, shot.createdAt, paths])} paths={paths} name={shot.name}
          video={video} unavailable={galleryText.previewUnavailable} shot={shot} nativeMp4={nativeMp4}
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
        {tags.length > 0 && <div className="truncate text-[11px] text-muted" title={tags.join(", ")}>{tags.join(" · ")}</div>}
        {layout === "details" && <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted">
          <div className="min-w-0"><dt>{properties.format}</dt><dd className="truncate font-mono">{shot.format.toUpperCase()}</dd></div>
          <div className="min-w-0"><dt>{properties.size}</dt><dd className="truncate font-mono">{shot.sizeBytes.toLocaleString(language)} B</dd></div>
          <div className="col-span-2 min-w-0"><dt>{properties.location}</dt><dd className="truncate" title={shot.filePath}>{shot.filePath}</dd></div>
        </dl>}
      </div>
      <button type="button" disabled={favoriteBusy}
        aria-label={favoriteLabel + ": " + shot.name} title={favoriteLabel} aria-pressed={favorite}
        className={`absolute bottom-2 right-2 z-10 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white focus-visible:ring-2 focus-visible:ring-accent ${favorite ? "opacity-100" : "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100"}`}
        onClick={async event => {
          event.stopPropagation();
          if (favoriteLock.current) return;
          favoriteLock.current = true;
          setFavoriteBusy(true);
          try { await onFavorite(!favorite); }
          finally { favoriteLock.current = false; setFavoriteBusy(false); }
        }}>
        <Star size={15} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
      </button>
      <div className="snapvere-gallery-card-actions absolute right-2 top-2 z-10 flex gap-1">
        {onDragOut && <button type="button" aria-label={dragLabel + ": " + shot.name} title={dragLabel}
          className="grid h-8 w-8 touch-none cursor-grab place-items-center rounded-full bg-black/65 text-white hover:bg-black/85 focus-visible:ring-2 focus-visible:ring-accent"
          onClick={event => event.stopPropagation()}
          onPointerDown={event => {
            if (event.button !== 0 || event.pointerType !== "mouse" || dragLock.current) return;
            event.stopPropagation();
            dragOrigin.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={event => {
            const origin = dragOrigin.current;
            if (!origin || origin.id !== event.pointerId || dragLock.current || (event.buttons & 1) === 0) return;
            if (Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 6) return;
            dragOrigin.current = null;
            dragLock.current = true;
            event.preventDefault();
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            void onDragOut().finally(() => { dragLock.current = false; });
          }}
          onPointerUp={() => { dragOrigin.current = null; }}
          onPointerCancel={() => { dragOrigin.current = null; }}
          onLostPointerCapture={() => { dragOrigin.current = null; }}>
          <Grip size={16} aria-hidden="true" />
        </button>}
        <button type="button" onClick={event => { event.stopPropagation(); onOpenMenu(); }}
          aria-haspopup="dialog" title={properties.actions}
          aria-label={properties.actions + ": " + shot.name}
          className="grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white hover:bg-black/85 focus-visible:ring-2 focus-visible:ring-accent">
          <MoreHorizontal size={17} aria-hidden="true" />
        </button>
      </div>
    </article>
  );
}
