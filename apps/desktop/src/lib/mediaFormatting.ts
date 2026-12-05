// Snapvere by Brendigo
import type { Language } from "./i18n";

// Two precision variants per locale. Bound the cache even for unexpected
// runtime locale values; do not retain arbitrary keys indefinitely.
const sizeFormatters = new Map<string, Intl.NumberFormat>();
const MAX_SIZE_FORMATTERS = 48;

function sizeFormatter(language: Language, digits: number): Intl.NumberFormat {
  const locale = language === "en" ? "en-GB" : language;
  const key = `${locale}:${digits}`;
  const cached = sizeFormatters.get(key);
  if (cached) return cached;
  const formatter = new Intl.NumberFormat(locale, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  if (sizeFormatters.size < MAX_SIZE_FORMATTERS) sizeFormatters.set(key, formatter);
  return formatter;
}

/** Never let corrupt persisted metadata crash gallery rendering. */
export function formatMediaSize(bytes: number, language: Language = "en"): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.floor(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"] as const;
  const exponent = bytes >= 1024 ** 4 ? 4 : bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1;
  const value = bytes / 1024 ** exponent;
  const formatted = sizeFormatter(language, exponent >= 2 ? 1 : 0).format(value);
  return `${formatted} ${units[exponent - 1]}`;
}

// A short cache lifetime avoids retaining the implicit system timezone for
// the entire session. A backwards wall-clock change also invalidates it.
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const MAX_DATE_FORMATTERS = 24;
const DATE_CACHE_MS = 30_000;
let dateCacheStarted = 0;

function dateFormatter(language: Language): Intl.DateTimeFormat {
  const now = Date.now();
  if (now < dateCacheStarted || now - dateCacheStarted >= DATE_CACHE_MS) {
    dateFormatters.clear();
    dateCacheStarted = now;
  }
  const locale = language === "en" ? "en-GB" : language;
  const cached = dateFormatters.get(locale);
  if (cached) return cached;
  const formatter = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  if (dateFormatters.size < MAX_DATE_FORMATTERS) dateFormatters.set(locale, formatter);
  return formatter;
}

export function formatMediaDate(timestampMs: number, language: Language = "en"): string {
  if (!Number.isFinite(timestampMs)) return "—";
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.getTime())) return "—";
  return dateFormatter(language).format(date);
}
