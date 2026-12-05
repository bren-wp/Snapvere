// Snapvere by Brendigo
// Lock down the retained sharing surface's zero-telemetry and CSP policy.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import test from "node:test";

const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const read = (path) => readFileSync(join(root, path), "utf8");

test("retired domain-root sources and marketing hosting configuration stay absent", () => {
  for (const path of ["site", "snpv.re", "netlify.toml"]) {
    assert.equal(existsSync(join(root, path)), false, path);
  }
});

test("sharing viewer and direct transfer do not embed analytics or tracking", () => {
  for (const path of ["index.html", "direct.html", "share.js", "share-history.js", "direct.mjs"]) {
    assert.doesNotMatch(read("services/sharing/" + path), /analytics\.js|data-consent-open|googletagmanager|snapvereTrack|gtag\(|gaId|sendBeacon|dataLayer/i, path);
  }
});

test("PHP and Node sharing CSP prohibit external scripts and unreviewed connections", () => {
  for (const path of ["deploy/snpv.re/service.php", "services/sharing/server.mjs"]) {
    const source = read(path);
    assert.match(source, /default-src 'none'; script-src 'self';/);
    assert.match(source, /connect-src 'self';/);
    assert.match(source, /frame-ancestors 'none';/);
    assert.doesNotMatch(source, /unsafe-eval|connect-src \*|script-src \*/i);
  }
});
