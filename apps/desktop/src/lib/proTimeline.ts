// Snapvere by Brendigo
export type ReviewRange = { start: number; end: number };
export const MIN_REVIEW_SECONDS = 0.1;

export function validReviewRange(range: ReviewRange | null, duration: number): range is ReviewRange {
  return range !== null && Number.isFinite(duration) && duration > 0
    && Number.isFinite(range.start) && Number.isFinite(range.end)
    && range.start >= 0 && range.end <= duration && range.end > range.start
    // Decimal timecodes can subtract to just below 100 ms. Allow only
    // floating-point representation error, not a shorter practical range.
    && range.end - range.start + Math.min(1e-9, Number.EPSILON * Math.max(1, range.end)) >= MIN_REVIEW_SECONDS;
}

export function setReviewBoundary(
  range: ReviewRange | null, edge: "start" | "end", time: number, duration: number,
): ReviewRange | null {
  if (!Number.isFinite(time) || !Number.isFinite(duration) || duration < MIN_REVIEW_SECONDS) return null;
  const current = validReviewRange(range, duration) ? range : { start: 0, end: duration };
  const value = Math.max(0, Math.min(duration, time));
  const next = { ...current, [edge]: value };
  return validReviewRange(next, duration) ? next : current;
}

export function reviewLoopTarget(
  range: ReviewRange | null, enabled: boolean, time: number, duration: number,
): number | null {
  if (!enabled || !validReviewRange(range, duration) || !Number.isFinite(time)) return null;
  return time < range.start || time >= range.end ? range.start : null;
}


/** Registered-media metadata binding, not a cryptographic content fingerprint.
 * Only review instructions are persisted; no source path, bytes or stream token. */
type ReviewSource = {id:string; sizeBytes:number; createdAt:number; width:number; height:number; format:string};
function reviewIdentity(source: ReviewSource) {
  const {id,sizeBytes,createdAt,width,height,format}=source;
  if (!id || id.length>128 || !/^[a-zA-Z0-9_-]+$/.test(id) || format !== "mp4" ||
      ![sizeBytes,createdAt,width,height].every(Number.isSafeInteger) ||
      sizeBytes<=0 || createdAt<0 || width<=0 || height<=0) throw new Error("Invalid video source");
  return {id,sizeBytes,createdAt,width,height,format};
}
function reviewKey(source: ReviewSource): string {
  return "snapvere.video-review.v1."+reviewIdentity(source).id;
}

/** Explicit save only: never replace an existing saved range when preview
 * is opened, cleared, retried or a different media item is selected. */
export function saveVideoReview(source: ReviewSource, duration:number, range:ReviewRange,
    store?:Pick<Storage,"setItem">): void {
  const identity=reviewIdentity(source);
  if (!validReviewRange(range,duration)) throw new Error("Invalid video review range");
  const raw=JSON.stringify({version:1,source:identity,duration,range:{start:range.start,end:range.end}});
  (store ?? localStorage).setItem(reviewKey(source),raw);
}

/** Refuse stale metadata, changed duration, oversized or malformed records. */
export function loadVideoReview(source: ReviewSource,duration:number,
    store?:Pick<Storage,"getItem">): ReviewRange|null {
  const identity=reviewIdentity(source);
  if (!Number.isFinite(duration) || duration<MIN_REVIEW_SECONDS) throw new Error("Invalid video duration");
  const raw=(store ?? localStorage).getItem(reviewKey(source));
  if (raw===null) return null;
  if (raw.length>2048) throw new Error("Invalid saved video review");
  const record=JSON.parse(raw);
  if (!record || record.version!==1 || Object.keys(record).sort().join(",")!=="duration,range,source,version" ||
      !record.source || Object.keys(record.source).sort().join(",")!=="createdAt,format,height,id,sizeBytes,width" ||
      !Object.entries(identity).every(([key,value])=>record.source[key]===value) ||
      typeof record.duration!=="number" || !Number.isFinite(record.duration) ||
      Math.abs(record.duration-duration)>0.001 ||
      !record.range || Object.keys(record.range).sort().join(",")!=="end,start" ||
      !validReviewRange(record.range,duration)) throw new Error("Invalid or changed video review source");
  return {start:record.range.start,end:record.range.end};
}

/** A retry invalidates results but must not release an in-flight native operation. */
export class ReviewOperationGate {
  private session: object | null = null;
  private operation: { session: object } | null = null;

  get busy(): boolean { return this.operation !== null; }
  get canEdit(): boolean { return this.session !== null && !this.busy; }

  openSession(): object {
    const session = {};
    this.session = session;
    return session;
  }
  closeSession(session: object): void {
    if (this.session === session) this.session = null;
  }
  begin(): { session: object } | null {
    if (!this.session || this.busy) return null;
    const operation = { session: this.session };
    this.operation = operation;
    return operation;
  }
  isCurrent(operation: { session: object }): boolean {
    return this.operation === operation && this.session === operation.session;
  }
  finish(operation: { session: object }): boolean {
    if (this.operation !== operation) return false;
    this.operation = null;
    return this.session !== null;
  }
}

/** Build a new clip without altering a previously committed multi-clip project. */
export function appendTimelineRange(
  timeline: import("./ipc").VideoTimeline | null, range: ReviewRange | null, duration: number,
): import("./ipc").VideoTimeline {
  if (!validReviewRange(range, duration)) throw new Error("Invalid video range");
  const durationMs = Math.round(duration * 1000);
  const startMs = Math.round(range.start * 1000);
  const endMs = Math.min(durationMs, Math.round(range.end * 1000));
  if (durationMs > 7 * 24 * 60 * 60 * 1000 || endMs - startMs < 100 ||
      (timeline && (timeline.durationMs !== durationMs || timeline.clips.length >= 128))) {
    throw new Error("Invalid video timeline bounds");
  }
  return { durationMs, clips: [...(timeline?.clips ?? []), { startMs, endMs, speedPermille: 1000, muted: false }] };
}

/** A segment preview seeks the original media, not a rendered output. */
export function timelineClipRange(timeline: import("./ipc").VideoTimeline, index: number, duration: number): ReviewRange {
  if (timeline.durationMs !== Math.round(duration * 1000)) throw new Error("Video duration changed");
  const clip = timeline.clips[index];
  if (!clip) throw new Error("Invalid clip");
  const range = { start: clip.startMs / 1000, end: Math.min(duration, clip.endMs / 1000) };
  if (!validReviewRange(range, duration)) throw new Error("Invalid clip range");
  return range;
}
