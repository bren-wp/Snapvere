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


test("cached dates match fresh formatters across 24 target locales and invalid inputs", () => {
  const locales = ["en","hr","de","es","fr","it","pt","nl","pl","cs","sk","sl","sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"];
  const samples = [0, Date.UTC(2025, 4, 15, 12, 30), Date.UTC(2024, 1, 29, 23, 59), -1, NaN, Infinity, Number.MAX_VALUE];
  for (const locale of locales) {
    for (const timestamp of samples) {
      const date = new Date(timestamp);
      const expected = Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(locale === "en" ? "en-GB" : locale, {
        day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
      }).format(date) : "—";
      assert.equal(formatMediaDate(timestamp, locale), expected);
    }
  }
  for (let i = 0; i < 80; i++) {
    assert.equal(formatMediaDate(0, "en-x-test" + i), new Intl.DateTimeFormat("en-x-test" + i, {
      day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    }).format(new Date(0)));
  }
});

test("date cache refreshes timezone after expiry and backwards clock changes", (t) => {
  const original = process.env.TZ;
  let now = Date.now() + 60_000;
  t.mock.method(Date, "now", () => now);
  const timestamp = Date.UTC(2025, 4, 15, 12, 30);
  const fresh = () => new Intl.DateTimeFormat("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  }).format(new Date(timestamp));
  try {
    process.env.TZ = "UTC";
    const first = formatMediaDate(timestamp);
    assert.equal(first, fresh());
    process.env.TZ = "America/New_York";
    assert.notEqual(first, fresh());
    now += 30_000;
    assert.equal(formatMediaDate(timestamp), fresh());
    process.env.TZ = "UTC";
    now -= 60_000;
    assert.equal(formatMediaDate(timestamp), fresh());
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
    now -= 60_000;
    formatMediaDate(timestamp);
    t.mock.restoreAll();
  }
});
