// Snapvere by Brendigo
import test from "node:test";
import assert from "node:assert/strict";
import { COLLECTION_KEY, EXPORT_PROFILE_KEY, SAVED_LIMIT, readCollections, readExportProfiles, saveCollection, saveExportProfile, deleteCollection, deleteExportProfile } from "../src/lib/proSavedWorkspaces.ts";

function memory() {
  const values = new Map();
  return { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
}
test("collections preserve independent query and category, without storing capture data", () => {
  const store = memory();
  const selection = { query: "work", filter: "images" };
  saveCollection("Work", selection, store);
  selection.query = "changed";
  assert.deepEqual(readCollections(store), [{ name: "Work", query: "work", filter: "images" }]);
  assert.throws(() => saveCollection("Work", selection, store));
  assert.deepEqual(deleteCollection("Work", store), []);
});
test("profiles use the native preset allowlist, reject corrupt data and enforce limits", () => {
  const store = memory();
  store.setItem(EXPORT_PROFILE_KEY, JSON.stringify([{ name: "Bad", preset: "../bad" }, { name: "Good", preset: "png3840" }]));
  assert.deepEqual(readExportProfiles(store), [{ name: "Good", preset: "png3840" }]);
  assert.throws(() => saveExportProfile("Good", "original", store));
  assert.throws(() => saveExportProfile("bad", "../bad", store));
  for (let i = 1; i < SAVED_LIMIT; i++) saveExportProfile("Profile " + i, "webp", store);
  assert.throws(() => saveExportProfile("Over limit", "png", store));
  assert.equal(deleteExportProfile("Good", store).length, SAVED_LIMIT - 1);
  store.setItem(COLLECTION_KEY, JSON.stringify([{ name: "invalid", query: "a", filter: "other" }]));
  assert.deepEqual(readCollections(store), []);
});
test("storage failure is explicit rather than reporting an unsaved profile as saved", () => {
  const store = { getItem: () => null, setItem: () => { throw Error("quota"); } };
  assert.throws(() => saveExportProfile("Work", "png", store), /quota/);
});

test("smart collections can retain the favorites category", () => {
  const values = new Map();
  const store = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  saveCollection("Pinned", { query: "", filter: "favorites" }, store);
  assert.deepEqual(readCollections(store), [{ name: "Pinned", query: "", filter: "favorites" }]);
});

test("failed storage reads never authorize a destructive workspace write", () => {
  let writes = 0;
  const store = { getItem: () => { throw Error("unavailable"); }, setItem: () => { writes++; } };
  assert.deepEqual(readCollections(store), []);
  assert.throws(() => saveCollection("Work", {query:"",filter:"all"}, store), /unavailable/);
  assert.throws(() => deleteCollection("Work", store), /unavailable/);
  assert.throws(() => saveExportProfile("Work", "png", store), /unavailable/);
  assert.throws(() => deleteExportProfile("Work", store), /unavailable/);
  assert.equal(writes, 0);
});

test("corrupt, oversized and ambiguous stores are retained without rewriting", () => {
  const store = memory();
  for (const raw of ["", "{", "{}", " ".repeat(8193),
    JSON.stringify([{name:"Same",preset:"png"},{name:"Same",preset:"webp"}])]) {
    store.setItem(EXPORT_PROFILE_KEY, raw);
    assert.throws(() => saveExportProfile("New", "png", store));
    assert.throws(() => deleteExportProfile("Same", store));
    assert.equal(store.getItem(EXPORT_PROFILE_KEY), raw);
  }
});

test("workspace mutations preserve unknown rows and additional legacy fields", () => {
  const store = memory();
  const unknown = {name:"Future",preset:"future-format",data:{keep:true}};
  const known = {name:"Existing",preset:"png",futureSetting:42};
  store.setItem(EXPORT_PROFILE_KEY, JSON.stringify([unknown,known]));
  assert.deepEqual(saveExportProfile("New", "webp", store), [
    {name:"Existing",preset:"png"},{name:"New",preset:"webp"}
  ]);
  assert.deepEqual(JSON.parse(store.getItem(EXPORT_PROFILE_KEY)), [
    unknown,known,{name:"New",preset:"webp"}
  ]);
  const before = store.getItem(EXPORT_PROFILE_KEY);
  deleteExportProfile("Missing", store);
  assert.equal(store.getItem(EXPORT_PROFILE_KEY), before);
  deleteExportProfile("Existing", store);
  assert.deepEqual(JSON.parse(store.getItem(EXPORT_PROFILE_KEY)), [
    unknown,{name:"New",preset:"webp"}
  ]);
});

test("all valid saved profiles remain readable when legacy rows precede them", () => {
  const store = memory();
  const unknown = Array.from({length:12}, (_,i) => ({name:"Unknown "+i,preset:"future"}));
  store.setItem(EXPORT_PROFILE_KEY, JSON.stringify(unknown));
  for (let i=0;i<SAVED_LIMIT;i++) saveExportProfile("Valid "+i, "png", store);
  assert.equal(readExportProfiles(store).length, SAVED_LIMIT);
  assert.throws(() => saveExportProfile("Overflow", "png", store));
  assert.deepEqual(JSON.parse(store.getItem(EXPORT_PROFILE_KEY)).slice(0,12), unknown);
});
