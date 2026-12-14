// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGES, normalizeLanguage } from "../src/lib/i18n.ts";
import { readFileSync } from "node:fs";
import { OCR_CONFIDENCE_COPY } from "../src/lib/ocrConfidenceCopy.ts";
import { clipboardImportCopy, localImportCopy } from "../src/lib/clipboardImportCopy.ts";

test("all supported desktop languages have nonempty import labels", () => {
  for (const { code } of LANGUAGES) {
    const copy = clipboardImportCopy(code);
    assert.ok(copy.action.length >= 8, code);
    assert.ok(copy.saved.length >= 12, code);
    assert.ok(copy.failed.length >= 20, code);
  }
});
test("Croatian clipboard copy describes an explicit PNG import", () => {
  const hr = clipboardImportCopy("hr");
  assert.match(hr.action, /međuspremnika/);
  assert.match(hr.saved, /galeriju/);
  assert.match(hr.failed, /PNG/);
});

test("local file import has a translated action and format-specific failure", () => {
  for (const { code } of LANGUAGES) {
    const copy = localImportCopy(code);
    assert.ok(copy.action.length >= 5, code);
    assert.ok(copy.saved.length >= 12, code);
    for (const format of ["PNG", "JPEG", "WebP", "GIF"]) assert.ok(copy.failed.includes(format), code);
  }
  assert.equal(localImportCopy("hr").action, "Uvezi sliku");
});

test("Windows video import copy exposes the real MP4 size limit", () => {
  for (const { code } of LANGUAGES) {
    assert.match(localImportCopy(code, true).failed, /MP4/);
    assert.match(localImportCopy(code, true).failed, /64/);
    assert.doesNotMatch(localImportCopy(code).failed, /MP4/);
  }
});

test("unknown and inherited language identifiers fall back to English import copy", () => {
  for (const code of [undefined, null, "sv", "en-US", "__proto__", "constructor", "toString"]) {
    assert.deepEqual(clipboardImportCopy(code), clipboardImportCopy("en"));
    assert.deepEqual(localImportCopy(code), localImportCopy("en"));
    assert.deepEqual(localImportCopy(code, true), localImportCopy("en", true));
  }
});

test("import and OCR candidate copy tracks live English and preserves format constraints", () => {
  const draft = JSON.parse(readFileSync(new URL("../../../tools/localization-import-ocr-candidates.json", import.meta.url), "utf8"));
  assert.equal(draft.status, "draft-not-enabled");
  assert.deepEqual(draft.groups, {
    clipboard: Object.values(clipboardImportCopy("en")),
    image: Object.values(localImportCopy("en")),
    media: Object.values(localImportCopy("en", true)),
    ocr: [OCR_CONFIDENCE_COPY.en],
  });
  const expected = ["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"];
  assert.deepEqual(Object.keys(draft.locales), expected);
  const keys = Object.values(draft.groups).flat();
  for (const [code, row] of Object.entries(draft.locales)) {
    assert.equal(normalizeLanguage(code), "en");
    assert.equal(row.length, keys.length);
    for (const [i, value] of row.entries()) {
      assert.equal(typeof value, "string");
      assert.ok(value.trim(), code + ": " + keys[i]);
      assert.notEqual(value, keys[i]);
    }
    for (const format of ["PNG", "JPEG", "WebP", "GIF"]) {
      assert.ok(row[5].includes(format), code);
      assert.ok(row[8].includes(format), code);
    }
    assert.ok(row[2].includes("PNG"));
    assert.ok(row[8].includes("MP4") && row[8].includes("64 MiB"));
    assert.ok(row[9].includes("OCR"));
  }
  for (const {code} of LANGUAGES) assert.ok(OCR_CONFIDENCE_COPY[code].trim());
});
