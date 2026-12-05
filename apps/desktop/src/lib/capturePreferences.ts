// Snapvere by Brendigo
import type { ImageFormat } from "./types";

/** Shared screenshot export settings; kept pure for direct unit testing. */
export interface CapturePreferences {
  format: ImageFormat;
  quality: number;
}

export const DEFAULT_CAPTURE_PREFERENCES: Readonly<CapturePreferences> = {
  format: "png",
  quality: 92,
};

export function normalizeCapturePreferences(
  format: unknown,
  quality: unknown,
): CapturePreferences {
  const validFormat: ImageFormat =
    format === "jpg" || format === "webp" || format === "png" ? format : "png";
  const validQuality =
    typeof quality === "number" && Number.isFinite(quality)
      ? Math.max(1, Math.min(100, Math.round(quality)))
      : DEFAULT_CAPTURE_PREFERENCES.quality;
  return { format: validFormat, quality: validQuality };
}
