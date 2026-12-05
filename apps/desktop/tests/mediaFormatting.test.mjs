// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { formatMediaDate, formatMediaSize } from "../src/lib/mediaFormatting.ts";
import { LANGUAGES } from "../src/lib/i18n.ts";

test("all languages format gallery dates without crashing", () => {
  const timestamp = Date.UTC(2025, 4, 15, 12, 30);
  for (const { code } of LANGUAGES) {
    const formatted = formatMediaDate(timestamp, code);
    assert.ok(formatted.includes("2025"), `${code}: ${formatted}`);
    assert.equal(formatMediaDate(NaN, code), "—");
    assert.equal(formatMediaDate(Number.MAX_VALUE, code), "—");
  }
});

test("gallery sizes are localized and invalid metadata safely rejected", () => {
  assert.equal(formatMediaSize(0), "0 B");
  assert.equal(formatMediaSize(1024, "en"), "1 KB");
  assert.equal(formatMediaSize(1.5 * 1024 * 1024, "en"), "1.5 MB");
  assert.equal(formatMediaSize(1.5 * 1024 * 1024, "hr"), "1,5 MB");
  for (const input of [-1, NaN, Infinity]) assert.equal(formatMediaSize(input), "—");
});

test("large recordings and gallery totals use readable gigabyte and terabyte units", () => {
  assert.equal(formatMediaSize(2.5 * 1024 ** 3, "en"), "2.5 GB");
  assert.equal(formatMediaSize(2.5 * 1024 ** 3, "hr"), "2,5 GB");
  assert.equal(formatMediaSize(1024 ** 4, "en"), "1.0 TB");
});

test("cached size formatters preserve all locale and precision combinations", () => {
  const samples = [0, 1, 1023, 1024, 1536, 1048575, 1048576, 1572864,
    2.5 * 1024 ** 3, 1024 ** 4, Number.MAX_SAFE_INTEGER, -1, NaN, Infinity];
  const baseline = (bytes, language) => {
    if (!Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return `${Math.floor(bytes)} B`;
    const exponent = bytes >= 1024 ** 4 ? 4 : bytes >= 1024 ** 3 ? 3 : bytes >= 1024 ** 2 ? 2 : 1;
    const digits = exponent >= 2 ? 1 : 0;
    const formatted = new Intl.NumberFormat(language === "en" ? "en-GB" : language, {
      minimumFractionDigits: digits, maximumFractionDigits: digits,
    }).format(bytes / 1024 ** exponent);
    return `${formatted} ${["KB", "MB", "GB", "TB"][exponent - 1]}`;
  };
  for (const {code} of LANGUAGES) {
    for (const bytes of samples) assert.equal(formatMediaSize(bytes, code), baseline(bytes, code));
  }
  // Alternate locale and precision after cache initialization.
  for (const {code} of [...LANGUAGES].reverse()) {
    for (const bytes of [...samples].reverse()) assert.equal(formatMediaSize(bytes, code), baseline(bytes, code));
  }
  // Runtime callers cannot expand the cache without bound. Verify behavior
  // after exercising more than its capacity, including unsupported locales.
  for (let i = 0; i < 80; i++) {
    const code = "en-x-test" + i;
    assert.equal(formatMediaSize(1572864, code), baseline(1572864, code));
  }
  assert.equal(formatMediaSize(1572864, "hr"), baseline(1572864, "hr"));
});
