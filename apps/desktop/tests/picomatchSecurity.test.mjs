// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { picomatchProbe } from "./picomatchProbe.mjs";

const require = createRequire(import.meta.url);

test("picomatch build dependency is the reviewed patched fork", () => {
  const pkg = require("picomatch/package.json");
  assert.equal(pkg.name, "@ryotsu/picomatch");
  assert.equal(pkg.version, "4.0.7-a");
  assert.equal(pkg.license, "MIT");
});

test("patched picomatch matches ordinary files and rejects ReDoS patterns promptly", () => {
  // Run in a child process. An unpatched catastrophic regex must never stall CI indefinitely.
  const result = spawnSync(process.execPath, ["-e", picomatchProbe], {
    encoding: "utf8",
    timeout: 4000,
    windowsHide: true
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
});
