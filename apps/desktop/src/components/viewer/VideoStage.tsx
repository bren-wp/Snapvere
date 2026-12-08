// Snapvere by Brendigo
import { useLanguage } from "../../lib/LanguageProvider";
import { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { Pause, Play, RotateCcw, Volume2, VolumeX } from "lucide-react";
import type { Screenshot } from "../../lib/types";
import { PLAYBACK_SPEEDS, readVolume, toggleMute } from "../../lib/playerPreferences";
import StageError from "./StageError";
import { STUDIO_ENABLED } from "../../lib/edition";
import { ipc, type VideoTimelineAction, type VideoTimelineSnapshot } from "../../lib/ipc";
import { MIN_REVIEW_SECONDS, ReviewOperationGate, reviewLoopTarget, setReviewBoundary, validReviewRange, loadVideoReview, appendTimelineRange, timelineClipRange, type ReviewRange } from "../../lib/proTimeline";
import { proTimelineCopy, savedReviewCopy, videoTimelineCopy } from "../../lib/proTimelineCopy";

// ───────────────────────────────── video ─────────────────────────────────

export default function VideoStage({
  shot,
  active = true,
  chromeHidden,
  onPlayingChange,
  onToggleFullscreen,
  onOpenExternal,
}: {
  shot: Screenshot;
  active?: boolean;
  chromeHidden: boolean;
  onPlayingChange: (p: boolean) => void;
  onToggleFullscreen: () => void;
  onOpenExternal: () => void;
}) {
  const { t, language } = useLanguage();
  const ref = useRef<HTMLVideoElement>(null);
  const [streamToken, setStreamToken] = useState<string | null>(null);
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const fallback = useRef<{ token: string; started: boolean; url: string | null } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [failed, setFailed] = useState<string | null>(null);
  const [speed, setSpeed] = useState(1);
  const [review, setReview] = useState<ReviewRange | null>(null);
  const [loop, setLoop] = useState(false);
  const reviewCopy = proTimelineCopy(language);
  const savedCopy = savedReviewCopy(language);
  const timelineCopy = videoTimelineCopy(language);
  const [timeline, setTimeline] = useState<VideoTimelineSnapshot | null | undefined>(undefined);
  const [timelineError, setTimelineError] = useState(false);
  const reviewGate = useRef(new ReviewOperationGate()).current;
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewNotice, setReviewNotice] = useState<"saved"|"opened"|"empty"|"error"|null>(null);
  const reviewReady = STUDIO_ENABLED && validReviewRange(review, duration);
  const [{ volume, muted }, setSound] = useState(readVolume);

  useEffect(() => {
    let active = true;
    let token: string | null = null;
    setStreamToken(null);
    setSourceUrl(null);
    setFailed(null);
    setTime(0);
    setDuration(0);
    setPlaying(false);
    setEnded(false);
    setReview(null);
    setReviewNotice(null);
    setTimeline(undefined);
    setTimelineError(false);
    const session = reviewGate.openSession();
    // Retry invalidates UI results, but an in-flight native write must finish
    // before another review operation can start.
    setReviewBusy(reviewGate.busy);
    setLoop(false);
    void ipc.openVideoStream(shot.id).then(value => {
      if (!/^[0-9a-f-]{36}$/.test(value)) throw new Error("Invalid stream session");
      if (!active) { void ipc.closeVideoStream(value).catch(() => undefined); return; }
      token = value;
      fallback.current = { token: value, started: false, url: null };
      setStreamToken(value);
      setSourceUrl(convertFileSrc(value, "snapvere-media"));
    }).catch(error => { if (active) setFailed(String(error)); });
    return () => {
      active = false;
      reviewGate.closeSession(session);
      if (fallback.current?.token === token) {
        if (fallback.current?.url) URL.revokeObjectURL(fallback.current.url);
        fallback.current = null;
      }
      if (token) void ipc.closeVideoStream(token).catch(() => undefined);
    };
  }, [shot.id, attempt, reviewGate]);

  const recoverPlayback = useCallback((detail: string) => {
    const current = fallback.current;
    if (!current) { setFailed(detail); return; }
    if (current.started) {
      // Ignore a second error from the old URL while the fallback is loading.
      if (current.url) setFailed(detail);
      return;
    }
    current.started = true;
    setSourceUrl(null);
    setPlaying(false);
    void ipc.readBufferedVideo(current.token).then(bytes => {
      if (fallback.current !== current) return;
      if (!(bytes instanceof ArrayBuffer) || !bytes.byteLength || bytes.byteLength > 32 * 1024 * 1024) {
        throw new Error("Invalid buffered video response");
      }
      current.url = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
      setSourceUrl(current.url);
    }).catch(error => {
      if (fallback.current === current) setFailed(detail + "\n" + String(error));
    });
  }, []);

  useEffect(() => {
    if (!active) ref.current?.pause();
  }, [active, sourceUrl]);
  useEffect(() => onPlayingChange(playing), [playing, onPlayingChange]);
  useEffect(() => () => onPlayingChange(false), [onPlayingChange]);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.volume = volume;
    v.muted = muted;
    try {
      localStorage.setItem("snapvere-volume", JSON.stringify({ volume, muted }));
    } catch {
      /* bez pohrane — samo se ne zapamti */
    }
  }, [volume, muted, streamToken, sourceUrl]);

  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed, streamToken, sourceUrl]);

  const syncTime = useCallback((v: HTMLVideoElement) => {
    const target = STUDIO_ENABLED && !v.paused && !v.seeking
      ? reviewLoopTarget(review, loop, v.currentTime, v.duration) : null;
    if (target !== null) v.currentTime = target;
    setTime(v.currentTime);
  }, [review, loop]);

  // timeupdate dolazi ~4× u sekundi — za glatku traku čitamo vrijeme svaki frame.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let lastUpdate = 0;
    const tick = (timestamp: number) => {
      // 10Hz is smooth enough for playback progress and saves React renders/CPU.
      if (timestamp - lastUpdate >= 100 && ref.current) {
        syncTime(ref.current);
        lastUpdate = timestamp;
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, syncTime]);

  const toggle = useCallback(() => {
    const v = ref.current;
    if (!v) return;
    if (v.paused || v.ended) {
      const current = fallback.current;
      void v.play().catch(error => {
        if (fallback.current !== current || ref.current !== v) return;
        // A replaced source or user pause may legitimately abort play().
        if (error instanceof DOMException && error.name === "AbortError") return;
        recoverPlayback(String(error));
      });
    } else v.pause();
  }, [recoverPlayback]);

  const seekTo = useCallback((t: number) => {
    const v = ref.current;
    if (!v || !Number.isFinite(v.duration) || !Number.isFinite(t)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, t));
    setTime(v.currentTime);
  }, []);

  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof HTMLElement) || !e.target.closest(".viewer")) return;
      if (e.target instanceof HTMLElement &&
          e.target.closest('button, input, textarea, select, [role="slider"], [contenteditable="true"]')) return;
      const v = ref.current;
      if (!v) return;
      const k = e.key.toLowerCase();
      if (k === " " || k === "k") {
        e.preventDefault();
        toggle();
      } else if (k === "j") seekTo(v.currentTime - 5);
      else if (k === "l") seekTo(v.currentTime + 5);
      else if (k === "m") { e.preventDefault(); setSound(toggleMute); }
      else if (k === "home") seekTo(0);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, toggle, seekTo]);

  const openReviewRevision = async (previous: boolean) => {
    if (!streamToken) return;
    const operation = reviewGate.begin();
    if (!operation) return;
    setReviewBusy(true); setReviewNotice(null);
    try {
      const native = await ipc.loadVideoReview(shot.id, streamToken, previous);
      if (!reviewGate.isCurrent(operation)) return;
      if (native && Math.abs(native.duration - duration) > 0.001) throw new Error("Video duration changed");
      // Legacy data is not a previous committed revision and must never be
      // presented as recovery. It remains available through ordinary Open.
      const loaded = native ? { start: native.start, end: native.end }
        : previous ? null : loadVideoReview(shot, duration);
      if (!loaded) { setReviewNotice("empty"); return; }
      if (!validReviewRange(loaded, duration)) throw new Error("Invalid saved video range");
      setLoop(false); setReview(loaded); setReviewNotice("opened"); seekTo(loaded.start);
    } catch { if (reviewGate.isCurrent(operation)) setReviewNotice("error"); }
    finally { if (reviewGate.finish(operation)) setReviewBusy(false); }
  };

  const editTimeline = async (action: "load" | "append" | "undo" | "redo") => {
    if (!active || !streamToken || shot.format !== "mp4" || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS) return;
    if (action !== "load" && timeline === undefined) return;
    const operation = reviewGate.begin();
    if (!operation) return;
    setReviewBusy(true); setTimelineError(false);
    try {
      let request: VideoTimelineAction;
      if (action === "load") {
        request = { action: "load" };
      } else if (action === "append") {
        request = {
          action: "save", expectedRevision: timeline?.revision ?? 0,
          timeline: appendTimelineRange(timeline?.timeline ?? null, review, duration),
        };
      } else {
        if (!timeline || (action === "undo" ? !timeline.canUndo : !timeline.canRedo)) return;
        request = { action, expectedRevision: timeline.revision };
      }
      const result = await ipc.editVideoTimeline(shot.id, streamToken, request);
      if (!reviewGate.isCurrent(operation)) return;
      if (result && result.timeline.durationMs !== Math.round(duration * 1000)) throw new Error("Video duration changed");
      if (action !== "load" && !result) throw new Error("Timeline update missing");
      setTimeline(result);
    } catch {
      if (reviewGate.isCurrent(operation)) {
        // Require an explicit reload after a conflict or uncertain write.
        setTimeline(undefined);
        setTimelineError(true);
      }
    } finally { if (reviewGate.finish(operation)) setReviewBusy(false); }
  };

  if (failed !== null) return <StageError video detail={failed} onOpenExternal={onOpenExternal} onRetry={() => setAttempt(value => value + 1)} />;
  if (!streamToken || !sourceUrl) return <div role="status" className="absolute inset-0 grid place-items-center text-muted">{t("Loading…")}</div>;

  const silent = muted || volume === 0;

  return (
    <div className={`absolute inset-0 flex items-center justify-center px-12 pt-16 ${STUDIO_ENABLED ? (shot.format === "mp4" ? "pb-56" : "pb-40") : "pb-24"}`}>
      <video
        ref={ref}
        key={sourceUrl}
        src={sourceUrl}
        poster={shot.thumbPath ? convertFileSrc(shot.thumbPath) : undefined}
        autoPlay
        playsInline
        preload="metadata"
        className="max-h-full min-h-0 max-w-full rounded-lg bg-black shadow-[0_24px_80px_rgba(0,0,0,0.6)]"
        onClick={toggle}
        onDoubleClick={onToggleFullscreen}
        onPlay={() => {
          setPlaying(true);
          setEnded(false);
        }}
        onPause={() => setPlaying(false)}
        onEnded={(e) => {
          const v = e.currentTarget;
          if (STUDIO_ENABLED && loop && validReviewRange(review, v.duration)) {
            v.currentTime = review.start;
            void v.play().catch(() => { setPlaying(false); setEnded(true); });
            return;
          }
          setPlaying(false);
          setEnded(true);
        }}
        onTimeUpdate={(e) => syncTime(e.currentTarget)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
        onDurationChange={(e) => setDuration(e.currentTarget.duration)}
        onError={(e) => {
          const err = e.currentTarget.error;
          recoverPlayback(err ? `MediaError ${err.code}${err.message ? `: ${err.message}` : ""}` : "Video playback failed");
        }}
      />

      {/* veliki gumb kad stoji */}
      {!playing && (
        <div className="absolute left-1/2 top-[calc(50%-1rem)] -translate-x-1/2 -translate-y-1/2">
          <button
            onClick={toggle}
            className="lg grid h-16 w-16 place-items-center !rounded-full transition hover:brightness-125 active:scale-95 animate-pop"
            title={`${t(ended ? "Replay" : "Play")} (Space)`} aria-label={t(ended ? "Replay" : "Play")}
          >
            {ended ? <RotateCcw size={24} /> : <Play size={26} fill="currentColor" className="ml-1" />}
          </button>
        </div>
      )}

      {/* kontrole */}
      <div
        className={`absolute bottom-5 left-1/2 z-10 w-[min(760px,calc(100%-2.5rem))] -translate-x-1/2 transition-opacity duration-300 ${
          chromeHidden ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        {STUDIO_ENABLED && (
          <section aria-label={reviewCopy[0]} aria-busy={reviewBusy} className="mb-2 rounded-xl border border-white/15 bg-black/80 p-2 text-xs text-white">
            <div className="flex flex-wrap items-center gap-2">
              <strong>{reviewCopy[0]}</strong>
              <span className="font-mono tabular-nums">{reviewReady && review ? `${fmtReviewTime(review.start)} – ${fmtReviewTime(review.end)}` : "—"}</span>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={reviewBusy || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS || time > duration - MIN_REVIEW_SECONDS || (reviewReady && review !== null && time > review.end - MIN_REVIEW_SECONDS)}
                onClick={() => { if (!reviewGate.canEdit) return; setReviewNotice(null); setLoop(false); setReview(current => setReviewBoundary(current, "start", ref.current?.currentTime ?? time, duration)); }}>{reviewCopy[1]}</button>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={reviewBusy || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS || time < MIN_REVIEW_SECONDS || (reviewReady && review !== null && time < review.start + MIN_REVIEW_SECONDS)}
                onClick={() => { if (!reviewGate.canEdit) return; setReviewNotice(null); setLoop(false); setReview(current => setReviewBoundary(current, "end", ref.current?.currentTime ?? time, duration)); }}>{reviewCopy[2]}</button>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 aria-pressed:border-accent disabled:opacity-40"
                disabled={reviewBusy || !reviewReady} aria-pressed={loop && reviewReady}
                onClick={() => { if (!reviewGate.canEdit || !reviewReady || !review) return; if (!loop) seekTo(review.start); setLoop(!loop); }}>{reviewCopy[3]}</button>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={reviewBusy || !review} onClick={() => { if (!reviewGate.canEdit) return; setReviewNotice(null); setLoop(false); setReview(null); }}>{reviewCopy[4]}</button>
            </div>
            {reviewReady && review && (
              <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-white/15" aria-hidden="true">
                <div className="absolute inset-y-0 bg-accent" style={{ left: `${review.start / duration * 100}%`, width: `${(review.end - review.start) / duration * 100}%` }} />
              </div>
            )}
            {shot.format === "mp4" && <div className="mt-2 flex flex-wrap items-center gap-2">
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={!reviewReady || reviewBusy} onClick={async () => {
                  if (!validReviewRange(review,duration)) return;
                  const operation = reviewGate.begin();
                  if (!operation) return;
                  setReviewBusy(true); setReviewNotice(null);
                  try {
                    await ipc.storeVideoReview(shot.id,streamToken,{duration,start:review.start,end:review.end});
                    if (reviewGate.isCurrent(operation)) setReviewNotice("saved");
                  } catch { if (reviewGate.isCurrent(operation)) setReviewNotice("error"); }
                  finally {
                    if (reviewGate.finish(operation)) setReviewBusy(false);
                  }
                }}>{savedCopy.save}</button>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={reviewBusy || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS}
                onClick={() => void openReviewRevision(false)}>{savedCopy.open}</button>
              <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                disabled={reviewBusy || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS}
                onClick={() => void openReviewRevision(true)}>{savedCopy.previous}</button>
              {reviewNotice && <span role={reviewNotice==="error"?"alert":"status"}>{savedCopy[reviewNotice]}</span>}
            </div>}
            {shot.format === "mp4" && <div className="mt-2 border-t border-white/15 pt-2" aria-label={timelineCopy.title}>
              <div className="flex flex-wrap items-center gap-2">
                <strong>{timelineCopy.title}</strong>
                <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                  disabled={reviewBusy || !active || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS}
                  onClick={() => void editTimeline("load")}>{timelineCopy.open}</button>
                <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                  disabled={reviewBusy || !active || timeline === undefined || !reviewReady || (timeline?.timeline.clips.length ?? 0) >= 128}
                  onClick={() => void editTimeline("append")}>{timelineCopy.append}</button>
                <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                  disabled={reviewBusy || !active || !timeline?.canUndo}
                  onClick={() => void editTimeline("undo")}>{timelineCopy.undo}</button>
                <button type="button" className="rounded-lg border border-white/20 px-2 py-1 disabled:opacity-40"
                  disabled={reviewBusy || !active || !timeline?.canRedo}
                  onClick={() => void editTimeline("redo")}>{timelineCopy.redo}</button>
                {timelineError && <span role="alert">{timelineCopy.error}</span>}
                {timeline === null && <span role="status">{timelineCopy.empty}</span>}
              </div>
              {timeline && <div className="mt-1 flex gap-1 overflow-x-auto" role="group" aria-label={timelineCopy.title}>
                {timeline.timeline.clips.map((clip, index) => (
                  <button type="button" key={index} className="shrink-0 rounded border border-white/20 px-2 py-1 font-mono disabled:opacity-40"
                    disabled={reviewBusy || !active}
                    onClick={() => {
                      if (!reviewGate.canEdit) return;
                      try {
                        const range = timelineClipRange(timeline.timeline, index, duration);
                        setLoop(false); setReview(range); setReviewNotice(null); seekTo(range.start);
                      } catch { setTimelineError(true); }
                    }}>{index + 1}. {fmtReviewTime(clip.startMs / 1000)}–{fmtReviewTime(clip.endMs / 1000)}</button>
                ))}
              </div>}
            </div>}
            <p className="mt-1 text-white/65">{reviewCopy[5]}</p>
          </section>
        )}
        <div className="lg flex items-center gap-2 !rounded-full px-2 py-1.5">
          <button className="lg-btn shrink-0" title={`${t(playing ? "Pause" : "Play")} (Space)`} aria-label={t(playing ? "Pause" : "Play")} onClick={toggle}>
            {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
          </button>
          <span className="w-[92px] shrink-0 text-center font-mono text-[11px] tabular-nums text-white/80">
            {fmtTime(time)} / {fmtTime(duration)}
          </span>
          <Scrubber time={time} duration={duration} onSeek={seekTo} />
          <button
            className="lg-btn shrink-0"
            title={`${t(silent ? "Unmute" : "Mute")} (M)`} aria-label={t(silent ? "Unmute" : "Mute")}
            onClick={() => setSound(toggleMute)}
          >
            {silent ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={silent ? 0 : volume}
            onChange={(e) => setSound({ volume: Number(e.target.value), muted: false })}
            onPointerUp={(e) => e.currentTarget.blur()}
            className="vw-range w-20 shrink-0"
            aria-label={t("Volume")}
            style={{ ["--p" as string]: `${(silent ? 0 : volume) * 100}%` }}
          />
          <button
            className="h-8 w-11 shrink-0 rounded-full font-mono text-[11px] tabular-nums transition hover:bg-white/15"
            title={t("Playback speed")} aria-label={t("Playback speed")}
            onClick={() => setSpeed((s) => PLAYBACK_SPEEDS[(PLAYBACK_SPEEDS.indexOf(s) + 1) % PLAYBACK_SPEEDS.length])}
          >
            {speed}×
          </button>
        </div>
      </div>
    </div>
  );
}

/** Traka napretka — klik ili povlačenje premota; hover pokaže vrijeme. */
function Scrubber({ time, duration, onSeek }: { time: number; duration: number; onSeek: (t: number) => void }) {
  const { t } = useLanguage();
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [dragging, setDragging] = useState(false);
  const safeDuration = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const pct = safeDuration > 0 ? Math.min(100, (time / safeDuration) * 100) : 0;

  const at = (clientX: number) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - r.left) / r.width));
  };

  return (
    <div
      ref={ref}
      className="group relative h-8 min-w-0 flex-1 cursor-pointer"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        if (safeDuration > 0) onSeek(at(e.clientX) * safeDuration);
      }}
      onPointerMove={(e) => {
        const f = at(e.clientX);
        setHover(f);
        if (dragging && safeDuration > 0) onSeek(f * safeDuration);
      }}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
      onLostPointerCapture={() => setDragging(false)}
      onPointerLeave={() => setHover(null)}
      onKeyDown={(event) => {
        if (!safeDuration) return;
        let target: number;
        switch (event.key) {
          case "ArrowLeft": case "ArrowDown":
            target = Math.max(0, time - 5); break;
          case "ArrowRight": case "ArrowUp":
            target = Math.min(safeDuration, time + 5); break;
          case "Home": target = 0; break;
          case "End": target = safeDuration; break;
          default: return;
        }
        event.preventDefault();
        onSeek(target);
      }}
      tabIndex={0}
      role="slider"
      aria-label={t("Seek")}
      aria-valuemin={0}
      aria-valuemax={Math.round(safeDuration)}
      aria-valuenow={Math.round(time)}
    >
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/15 transition-[height] group-hover:h-1.5">
        {hover !== null && (
          <div className="absolute inset-y-0 left-0 bg-white/15" style={{ width: `${hover * 100}%` }} />
        )}
        <div className="absolute inset-y-0 left-0 rounded-full bg-accent" style={{ width: `${pct}%` }} />
      </div>
      <div
        className={`absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow transition-transform ${
          dragging ? "scale-110" : "scale-0 group-hover:scale-100"
        }`}
        style={{ left: `${pct}%` }}
      />
      {hover !== null && duration > 0 && (
        <span
          className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded-md bg-black/85 px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-white"
          style={{ left: `${hover * 100}%` }}
        >
          {fmtTime(hover * duration)}
        </span>
      )}
    </div>
  );
}

function fmtReviewTime(seconds: number) {
  return `${fmtTime(seconds)}.${Math.floor((seconds % 1) * 10)}`;
}

function fmtTime(s: number) {
  if (!Number.isFinite(s) || s < 0) s = 0;
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

