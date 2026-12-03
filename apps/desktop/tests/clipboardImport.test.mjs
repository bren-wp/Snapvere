// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { LANGUAGES } from "../src/lib/i18n.ts";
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
