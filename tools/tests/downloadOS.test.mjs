// Snapvere by Brendigo
// Exercise the actual landing-page OS routing; downloads themselves are explicit.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInContext, createContext } from "node:vm";
import test from "node:test";

const source = path => readFileSync(new URL("../../" + path, import.meta.url), "utf8");

function route(target) {
  const attributes = new Map(), listeners = new Map();
  const element = {
    dataset: { os: target },
    setAttribute: (key, value) => attributes.set(key, value),
    addEventListener: (key, value) => listeners.set(key, value),
    classList: { contains: () => false, replace() {} },
  };
  const context = createContext({
    window: {},
    navigator: { platform: "", userAgent: "" },
    document: {
      addEventListener() {},
      getElementById: () => null,
      querySelectorAll: selector => selector === "[data-os]" ? [element] : [],
    },
  });
  runInContext(source("site/config.js"), context);
  runInContext(source("site/app.js"), context);
  runInContext("wireDownloads()", context);
  return { href: attributes.get("href"), blocked: listeners.has("click") };
}

test("download OS routing accepts only the two advertised targets", () => {
  for (const os of ["windows", "linux"]) {
    assert.deepEqual(route(os), { href: "/download/?os=" + os, blocked: false });
  }
  for (const value of [null, "", "unsupported", "Windows", "mobile", 1]) {
    assert.deepEqual(route(value), { href: undefined, blocked: true });
  }
});

test("prototype property names never become supported operating systems", () => {
  for (const value of ["constructor", "__proto__", "toString", "valueOf", "hasOwnProperty"]) {
    assert.deepEqual(route(value), { href: undefined, blocked: true });
  }
});

test("download destinations cannot auto-launch a package from URL parameters", () => {
  for (const path of ["site/download/index.html", "site/download/tauri/index.html", "site/download/legacy/index.html"]) {
    const html = source(path);
    assert.doesNotMatch(html, /<script\b|\bon[a-z]+\s*=|http-equiv\s*=\s*["']?refresh|javascript:/i);
  }
  assert.equal(source("site/download.js").replace(/\/\/[^\n]*/g, "").trim(), "");
});
