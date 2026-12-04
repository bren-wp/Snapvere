// Snapvere by Brendigo
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
const source = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");
const packages = ["Snapvere-Portable.exe", "Snapvere-Setup.exe", "Snapvere-Setup.msi",
  "Snapvere-Linux-amd64.deb", "Snapvere-Linux-x86_64.AppImage"];

test("legacy Windows and unified desktop distribution channels stay isolated", () => {
  const legacy = source("site/download/legacy/index.html");
  const frontend = source("apps/desktop/src/lib/updateFeed.ts");
  const generator = source("tools/generate_update_manifest.py");
  const builder = source("tools/build_web_packages.py");
  assert.ok(source("site/config.js").includes('version: "0.2.4"'));
  assert.ok(legacy.includes("EARLIER EDITION · v0.2.4"));
  assert.ok(legacy.includes("Do not install over a current edition."));
  assert.deepEqual([...legacy.matchAll(/href="(\/files\/[^"]+)"/g)].map(m => m[1]).sort(),
    [...packages.slice(0, 3).map(name => "/files/" + name), "/files/SHA256SUMS.txt"].sort());
  for (const path of ["site/download/index.html", "site/download/tauri/index.html"]) {
    const html = source(path);
    assert.ok(html.includes('rel="canonical" href="https://snapvere.com/download/"'));
    assert.ok(html.includes('href="/download/legacy/"'));
    assert.ok(html.includes("Do not install a different edition over an existing installation."));
    assert.equal((html.match(/<!-- CURRENT_RELEASE_START -->/g) || []).length, 1);
    assert.equal((html.match(/<!-- CURRENT_RELEASE_END -->/g) || []).length, 1);
    assert.doesNotMatch(html, /href="\/files\/|github\.com/i);
  }
  assert.ok(builder.includes('target = staging / "files/current"'));
  assert.ok(builder.includes('href="/files/current/{name}" download'));
  assert.ok(builder.includes('for relative in ("download/index.html", "download/tauri/index.html")'));
  for (const name of packages) assert.ok(builder.includes('"' + name + '"'));
  assert.ok(frontend.includes('https://snapvere.com/download/tauri/'));
  assert.ok(!frontend.includes('https://snapvere.com/download/"'));
  assert.ok(generator.includes('https://snapvere.com/download/tauri/'));
  const catalog = JSON.parse(source("deploy/update.snapvere.com/stable.example.json"));
  assert.equal(catalog.product, "snapvere-installed-delta-v1");
  assert.equal(catalog.channel, "stable");
  assert.deepEqual(catalog.packages, []);
  assert.equal(catalog.download_url, undefined);
});
