// Snapvere by Brendigo
import {FEEDBACK_KEYS} from "../src/lib/i18nFeedback.ts";
import {HELP_KEYS} from "../src/lib/i18nHelp.ts";
import {GENERAL_KEYS} from "../src/lib/i18nGeneral.ts";
import {EDITOR_KEYS} from "../src/lib/i18nEditor.ts";
import {MISC_KEYS} from "../src/lib/i18nMisc.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { resolve, dirname } from "node:path";
import { galleryStatusCopy } from "../src/lib/galleryStatusCopy.ts";
import { mediaActionsCopy } from "../src/lib/mediaActionsCopy.ts";
import { recordingSetupCopy } from "../src/lib/recordingSetupCopy.ts";
import {
  ACTION_STRINGS,
  CORE_STRINGS,
  LANGUAGES,
  ALL_TRANSLATION_KEYS,
  hasTranslationKey,
  missingCoreTranslations,
  normalizeLanguage,
  translate,
  translationEntry,
} from "../src/lib/i18n.ts";

test("English is the stable default and exactly 12 unique locales are offered", () => {
  assert.equal(LANGUAGES.length, 12);
  assert.equal(LANGUAGES[0].code, "en");
  assert.equal(new Set(LANGUAGES.map(({ code }) => code)).size, LANGUAGES.length);
  assert.equal(normalizeLanguage(undefined), "en");
  assert.equal(normalizeLanguage(null), "en");
  assert.equal(normalizeLanguage("en-US"), "en");
  assert.equal(normalizeLanguage("__proto__"), "en");
  assert.equal(normalizeLanguage("../../secret"), "en");
});

test("Every offered language has complete nonempty core control translations", () => {
  assert.deepEqual(missingCoreTranslations(), []);
  assert.ok(CORE_STRINGS.length >= 35);
  assert.ok(ACTION_STRINGS.length >= 35);
  for (const { code } of LANGUAGES) {
    assert.equal(normalizeLanguage(code), code);
    for (const source of [...CORE_STRINGS, ...ACTION_STRINGS]) {
      assert.ok(translate(code, source).trim(), `Missing ${code} translation for ${source}`);
    }
  }
});

test("User-critical settings and capture labels are actually translated", () => {
  for (const { code } of LANGUAGES.filter(({ code }) => code !== "en")) {
    for (const source of ["Settings", "Language", "Capture region", "Delete"]) {
      assert.notEqual(translate(code, source), source, `${code}: ${source}`);
    }
  }
});

test("gallery and recorder actions are translated in each non-English locale", () => {
  for (const { code } of LANGUAGES.filter(({ code }) => code !== "en")) {
    for (const key of ["Play recording", "Show in folder", "Stop and save", "Discard",
      "Delete screenshot?", "Could not stop recording. Try again."]) {
      assert.notEqual(translate(code, key), key, `${code}: ${key}`);
    }
  }
});

test("catalog has unique keys and complete translations for every selected language", () => {
  assert.ok(ALL_TRANSLATION_KEYS.length > 200);
  assert.equal(new Set(ALL_TRANSLATION_KEYS).size, ALL_TRANSLATION_KEYS.length,
    "Duplicate source keys make translations ambiguous");
  assert.deepEqual(missingCoreTranslations(), []);
  for (const { code } of LANGUAGES) {
    for (const source of ALL_TRANSLATION_KEYS) {
      assert.ok(translationEntry(code, source)?.trim(), `Missing raw translation: ${code}: ${source}`);
      assert.equal(translate(code, source), translationEntry(code, source));
      if (code !== "en") assert.ok(hasTranslationKey(source));
    }
  }
});

test("all statically named interface translations are present in the catalogs", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const sourcePaths = [
    "windows/Settings.tsx", "windows/Home.tsx", "windows/Overlay.tsx",
    "windows/Editor.tsx", "windows/RecBar.tsx", "windows/RecDraw.tsx",
    "windows/RecFrame.tsx", "components/Viewer.tsx",
    "components/WindowFrame.tsx", "components/AppErrorBoundary.tsx",
    "components/home/CaptureCard.tsx", "components/home/EmptyGallery.tsx",
    "components/viewer/VideoStage.tsx", "components/viewer/ImageStage.tsx",
    "components/viewer/StageError.tsx", "windows/settings/SettingsControls.tsx",
  ];
  const missing = [];
  for (const path of sourcePaths) {
    const code = readFileSync(resolve(here, "../src", path), "utf8");
    for (const found of code.matchAll(/\bt\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) {
      if (!hasTranslationKey(found[1])) missing.push(`${path}: ${found[1]}`);
    }
  }
  assert.deepEqual(missing, [], `Missing translations: ${missing.join("; ")}`);
});

test("dynamic annotation, player and capture instructions also have translations", () => {
  const dynamic = [
    "Select", "Move / resize frame", "Replay", "Play", "Mute", "Unmute",
    "Paused", "Drag to select", "Drag to select the recording area",
    "for full screen", "to cancel", "Seek",
    "Choose the format and quality of your screenshots.",
    "Control video quality, audio sources and capture limits.",
    "Choose where captures are saved.",
    "Customize keyboard shortcuts for quick capture and recording.",
    "Make Snapvere feel right on your desktop.",
    "Review your privacy and storage controls.",
    "Version, product information, licensing and diagnostics.",
    "Try a different term.",
    "Use a shortcut or the button to take your first screenshot.",
  ];
  for (const source of dynamic) {
    assert.equal(hasTranslationKey(source), true, `Missing dynamic label: ${source}`);
  }
});

test("app TSX keeps visible labels and tooltips inside the localization layer", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const sourcePaths = [
    "windows/Settings.tsx", "windows/Home.tsx", "windows/Overlay.tsx",
    "windows/Editor.tsx", "windows/RecBar.tsx", "windows/RecDraw.tsx",
    "windows/RecFrame.tsx", "components/Viewer.tsx",
    "components/WindowFrame.tsx", "components/AppErrorBoundary.tsx",
    "components/home/CaptureCard.tsx", "components/home/EmptyGallery.tsx",
    "components/viewer/VideoStage.tsx", "components/viewer/ImageStage.tsx",
    "components/viewer/StageError.tsx", "windows/settings/SettingsControls.tsx",
  ];
  const hardcoded = [];
  const branding = new Set(["Snapvere", "Snapvere — Editor", "Settings", "SNAPVERE"]);
  const keyboardNames = new Set(["Enter", "Esc", "Fn", "PrintScreen"]);
  for (const path of sourcePaths) {
    const source = readFileSync(resolve(here, "../src", path), "utf8");
    // Attribute literals are visible on hover or to screen readers. The
    // WindowFrame title is an internal page discriminator, not a tooltip.
    for (const match of source.matchAll(/(?:aria-label|title|placeholder|hint)\s*=\s*"([^"]+)"/g)) {
      if (branding.has(match[1]) && source.slice(Math.max(0, match.index - 25), match.index).includes("WindowFrame")) continue;
      hardcoded.push(`${path}: attribute: ${match[1]}`);
    }
    // Avoid false positives from generic type declarations and keyboard glyphs.
    for (const match of source.matchAll(/>\s*([A-Za-zÀ-ž][^<>\n{}]*?)\s*</g)) {
      const label = match[1].trim();
      if (!label || branding.has(label) || keyboardNames.has(label) || label === "Promise") continue;
      hardcoded.push(`${path}: JSX text: ${label}`);
    }
  }
  assert.deepEqual(hardcoded, [], `Untranslated UI literals: ${hardcoded.join("; ")}`);
});

test("Unreviewed strings fall back to clear English, never placeholders or keys", () => {
  for (const { code } of LANGUAGES) {
    assert.equal(translate(code, "Audio device not available"), "Audio device not available");
  }
  assert.equal(translate("en", "Settings"), "Settings");
});

test("gallery load failures have a localized retry action in all twelve languages", () => {
  for (const { code } of LANGUAGES) {
    const { retry, refresh } = galleryStatusCopy(code);
    assert.ok(retry.trim(), `Missing gallery retry copy in ${code}`);
    assert.ok(refresh.trim(), `Missing gallery refresh copy in ${code}`);
    if (code !== "en") {
      assert.notEqual(retry, galleryStatusCopy("en").retry);
      assert.notEqual(refresh, galleryStatusCopy("en").refresh);
    }
  }
});

test("media manager layout and saved-media controls are localized in all twelve languages", () => {
  for (const code of ["en","hr","de","es","fr","it","pt","nl","pl","cs","sk","sl"]) {
    const words = galleryStatusCopy(code);
    for (const key of ["layout","grid","list","recentSaved","outsideFilter","showAll","recoverPreview","sort","newest","oldest","largest","smallest","recoveryFailed","favorites","addFavorite","removeFavorite","favoriteFailed"]) {
      assert.ok(words[key].trim(), code + ": " + key);
      if (code !== "en") assert.notEqual(words[key], galleryStatusCopy("en")[key]);
    }
  }
});

test("branded annotation dialog uses localized labels and no browser prompt", () => {
  for (const { code } of LANGUAGES) {
    for (const label of ["Add annotation text", "Add text", "Cancel", "Type…"]) {
      assert.ok(hasTranslationKey(label));
      assert.ok(translate(code, label).trim());
      if (code !== "en") assert.notEqual(translate(code, label), label);
    }
  }
  const editor = readFileSync(new URL("../src/windows/Editor.tsx", import.meta.url), "utf8");
  const dialog = readFileSync(new URL("../src/components/AnnotationTextDialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(editor, /window\.prompt\(/);
  assert.match(editor, /if \(pendingText \|\| e\.defaultPrevented/);
  assert.match(dialog, /showModal\(\)/);
  assert.match(dialog, /onCancel=/);
});

test("media actions and properties are localized in every shipped language", () => {
  for (const { code } of LANGUAGES) {
    const labels = mediaActionsCopy(code);
    assert.deepEqual(Object.keys(labels), Object.keys(mediaActionsCopy("en")));
    for (const value of Object.values(labels)) assert.ok(value.trim());
  }
});

test("monitor selection and cursor zoom controls are translated in all shipped locales", () => {
  for (const { code } of LANGUAGES) {
    const labels = recordingSetupCopy(code);
    assert.deepEqual(Object.keys(labels), ["monitor", "current", "zoom", "regionHint"]);
    for (const value of Object.values(labels)) assert.ok(value.trim());
    if (code !== "en") assert.notEqual(labels.regionHint, recordingSetupCopy("en").regionHint);
  }
});

test("recording startup and no-frame failures have actionable localized text", () => {
  const keys = ["No screen frame received within five active seconds. Restart recording or select another monitor.","Recording selection monitor is unavailable","Recording ended during startup","Could not start capture worker.","A recording or capture is already in progress.","Recording contains no frames."];
  for (const { code } of LANGUAGES) {
    for (const key of keys) {
      assert.ok(hasTranslationKey(key));
      assert.ok(translate(code, key).trim());
      if (code !== "en") assert.notEqual(translate(code, key), key);
    }
  }
});

test("raw translation entries never report fallback as completed localization", () => {
  for (const {code} of LANGUAGES) {
    assert.equal(translationEntry(code, "Uncatalogued message"), undefined);
    assert.equal(translate(code, "Uncatalogued message"), "Uncatalogued message");
    assert.equal(translationEntry(code, "__proto__"), undefined);
  }
  for (const code of ["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"])
    assert.equal(normalizeLanguage(code), "en", "Unfinished locale must not enter production picker");
});

test("candidate core, action, editor, miscellaneous and general translations cover all 12 target locales without enabling them", () => {
  const draft = JSON.parse(readFileSync(new URL("../../../tools/localization-core-candidates.json", import.meta.url), "utf8"));
  assert.equal(draft.status, "draft-not-enabled");
  const expected = ["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"];
  assert.deepEqual(Object.keys(draft.locales), expected);
  for (const code of expected) {
    assert.equal(normalizeLanguage(code), "en");
    assert.deepEqual(Object.keys(draft.locales[code]), [...CORE_STRINGS,...ACTION_STRINGS,...EDITOR_KEYS,...MISC_KEYS,...GENERAL_KEYS]);
    for (const key of [...CORE_STRINGS,...ACTION_STRINGS,...EDITOR_KEYS,...MISC_KEYS,...GENERAL_KEYS]) assert.ok(draft.locales[code][key]?.trim(), code + ": " + key);
  }
});

test("password change copy covers each active locale and the form remains a separate domain component", async () => {
  const {cloudPasswordChangeCopy,cloudPasswordMismatch}=await import("../src/lib/cloudPasswordChangeCopy.ts");
  for (const {code} of LANGUAGES) {
    assert.equal(cloudPasswordChangeCopy[code].length,5);
    assert.ok(cloudPasswordChangeCopy[code].every(value=>value.trim()));
    assert.ok(cloudPasswordMismatch[code].trim());
  }
  const overview=readFileSync(new URL("../src/components/home/CloudAccountOverview.tsx",import.meta.url),"utf8");
  const form=readFileSync(new URL("../src/components/home/CloudPasswordChange.tsx",import.meta.url),"utf8");
  assert.match(overview,/<CloudPasswordChange /);
  assert.doesNotMatch(overview,/changeCloudPassword\(/);
  assert.match(form,/aria-invalid=/);
  assert.match(form,/clear\(\);setOpen\(false\)/);
  assert.match(form,/await changeCloudPassword\([\s\S]*?onSessionInvalidated\(\)/);
});

test("help candidates contain every key for all twelve additional languages", () => {
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-help-candidates.json",import.meta.url),"utf8"));
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.keys,[...HELP_KEYS]);
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,HELP_KEYS.length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("feedback candidates cover every message for all additional languages", () => {
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-feedback-candidates.json",import.meta.url),"utf8"));
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.keys,[...FEEDBACK_KEYS]);
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,draft.keys.length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("account navigation, auth titles and base native tray candidate groups match their English source",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-auth-tray-candidates.json",import.meta.url),"utf8"));
  const auth=readFileSync(new URL("../src/lib/cloudAuthCopy.ts",import.meta.url),"utf8");
  const tray=readFileSync(new URL("../src-tauri/src/tray_locale.rs",import.meta.url),"utf8");
  const parse=(source,pattern)=>JSON.parse(source.match(pattern)[1].replace(/,\s*\]$/,"]"));
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.groups.center,parse(auth,/const centerCopy:[\s\S]*?\n en:(\[[^\n]*\]),/));
  assert.deepEqual(draft.groups.auth,parse(auth,/const copy:[\s\S]*?\n en:(\[[^\n]*\]),/));
  assert.deepEqual(draft.groups.reset,parse(auth,/const resetTitles:[\s\S]*?\n en:(\[[^\n]*\]),/));
  assert.deepEqual(draft.groups.verify,["Verify email"]);
  assert.deepEqual(draft.groups.tray,parse(tray,/"en" => (\[[\s\S]*?\]),/));
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,Object.values(draft.groups).flat().length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("MFA and recovery candidate copy matches the account security catalog",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-security-candidates.json",import.meta.url),"utf8"));
  const source=readFileSync(new URL("../src/lib/cloudSecurityCopy.ts",import.meta.url),"utf8");
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.keys,JSON.parse(source.match(/\n en:(\[[^\n]*\]),/)[1]));
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,draft.keys.length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("MFA challenge labels accept recovery codes and security setup guards cancelled responses",()=>{
  const account=readFileSync(new URL("../src/components/home/CloudAccountPanel.tsx",import.meta.url),"utf8");
  const security=readFileSync(new URL("../src/components/home/CloudSecurityPanel.tsx",import.meta.url),"utf8");
  assert.match(account,/cloudSecurityCopy\[language\]\[4\]/);
  assert.match(account,/await cloudEmailMfa\([^;]+;\s*signal\.throwIfAborted\(\);/);
  assert.match(security,/aria-labelledby=\{heading\} aria-busy=\{disabled\}/);
  assert.match(security,/disabled=\{disabled\|\|!!setup\|\|!!codes\|\|!!fresh\}/);
  assert.match(security,/signal\.throwIfAborted\(\);\s*if\(result.kind!=="setup"\)/);
  assert.match(security,/signal\.throwIfAborted\(\);\s*if\(result.kind!=="codes"\)/);
});

test("native confirmation candidate groups preserve exact English source and remain inactive",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-native-dialog-candidates.json",import.meta.url),"utf8"));
  const source=readFileSync(new URL("../src-tauri/src/tray_locale.rs",import.meta.url),"utf8");
  assert.equal(draft.status,"draft-not-enabled");
  const body=fn=>{
    const start=source.indexOf("fn "+fn+"("),end=source.indexOf("\n}",start);
    assert.ok(start>=0&&end>start);
    return source.slice(start,end);
  };
  const single=fn=>JSON.parse(body(fn).match(/_ => ("[^"\n]*"),/)[1]);
  const tuple=fn=>JSON.parse("["+body(fn).match(/_ => \(([^\n]*)\),/)[1]+"]");
  assert.deepEqual(draft.groups.quarantine,[single("quarantine_warning"),single("quarantine_restore_title"),single("quarantine_restore_action")]);
  assert.deepEqual(draft.groups.batch,tuple("batch_deletion_labels"));
  assert.deepEqual(draft.groups.cloudSharing,tuple("cloud_sharing_labels"));
  assert.deepEqual(draft.groups.cloudCopy,tuple("cloud_copy_labels"));
  for(const [group,fn] of Object.entries({deletion:"deletion_labels",sharing:"sharing_labels",vault:"vault_unlock_labels",update:"update_install_labels"})){
    const start=source.indexOf("fn "+fn+"(");
    const end=source.indexOf("\n}",start);
    assert.ok(start>=0&&end>start);
    const keys=JSON.parse(source.slice(start,end).match(/_ => (\[[\s\S]*?\]),/)[1].replace(/,\s*\]$/,"]"));
    assert.deepEqual(draft.groups[group],keys);
  }
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,Object.values(draft.groups).flat().length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("registration candidate copy covers all source fields and consent notices",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-registration-candidates.json",import.meta.url),"utf8"));
  const source=readFileSync(new URL("../src/components/home/CloudRegistration.tsx",import.meta.url),"utf8");
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.keys,JSON.parse(source.match(/\n en:(\[[^\n]*\]),/)[1]));
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,draft.keys.length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("recovery copy is modular and MFA recovery uses the same proof label as login",()=>{
  const source=readFileSync(new URL("../src/components/home/CloudPasswordRecovery.tsx",import.meta.url),"utf8");
  const copy=readFileSync(new URL("../src/lib/cloudRecoveryCopy.ts",import.meta.url),"utf8");
  assert.match(source,/cloudSecurityCopy\[language\]\[4\]/);
  assert.match(source,/await cloudEmailResetMfa\([^;]+;\s*signal\.throwIfAborted\(\);/);
  assert.match(copy,/export const recoveryCopy:/);
  assert.match(copy,/export const resetCopy:/);
});

test("recovery candidate catalog covers both recovery flows",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-recovery-candidates.json",import.meta.url),"utf8"));
  const source=readFileSync(new URL("../src/lib/cloudRecoveryCopy.ts",import.meta.url),"utf8");
  const groups=[...source.matchAll(/\n en:(\[[^\n]*\]),/g)].map(m=>JSON.parse(m[1]));
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(Object.values(draft.groups),groups);
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,groups.flat().length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("account, library, editor and navigation candidate catalogs match their source groups",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-workspace-candidates.json",import.meta.url),"utf8"));
  const source=path=>readFileSync(new URL("../src/lib/"+path,import.meta.url),"utf8");
  const parse=(path,pattern)=>JSON.parse(source(path).match(pattern)[1]);
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.groups,{
    profile:parse("cloudOverviewCopy.ts",/const profileCopy:[^\n]*?\{en:(\[[^\]]+\])/),
    account:parse("cloudOverviewCopy.ts",/\n en:(\[[^\n]*\]),/),
    library:parse("cloudLibraryCopy.ts",/\n  en:(\[[^\n]*\]),/),
    logout:parse("cloudLibraryCopy.ts",/\n en:(\[[^\n]*\]),/),
    layers:parse("editorLayerCopy.ts",/\n  en:\s*(\[[^\n]*\]),/),
    project:parse("editorProjectCopy.ts",/\n  en:\s*(\[[^\n]*\]),/),
    navigation:parse("homeNavigationCopy.ts",/\n  en:\s*(\[[^\n]*\]),/)
  });
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,Object.values(draft.groups).flat().length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
    assert.equal(values[15].split(" / ").length,2);
  }
});

test("backup and update candidate catalogs cover source labels and messages",()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-backup-update-candidates.json",import.meta.url),"utf8"));
  const backupSource=readFileSync(new URL("../src/components/home/CloudCopySession.tsx",import.meta.url),"utf8");
  const updateSource=readFileSync(new URL("../src/components/UpdateNotice.tsx",import.meta.url),"utf8");
  const normalize=source=>source.replace(/\r\n/g,"\n");
  const capture=(source,pattern)=>{
    const match=source.match(pattern);
    assert.ok(match,`Missing localization source group: ${pattern}`);
    return match[1];
  };
  const parse=(source,pattern)=>JSON.parse(capture(source,pattern));
  const groups=(backupSource,updateSource)=>{
    const backup=normalize(backupSource),update=normalize(updateSource);
    return {
      backup:parse(backup,/\n  en:(\[[^\n]*\]),/),
      selection:parse(backup,/\n en:(\[[^\n]*\]),\n/),
      outside:parse(backup,/\n en:(\[[^\]]*\]),hr:/),
      notice:[...capture(update,/const en: TextSet = \{([\s\S]*?)\};/).matchAll(/:\s*"([^"]*)"/g)].map(x=>x[1]),
      unavailable:parse(update.slice(update.indexOf("const unavailableCopy")),/"en":\s*(\[[\s\S]*?\]),/),
      download:parse(update.slice(update.indexOf("const downloadCopy")),/"en":\s*(\[[\s\S]*?\]),/),
      install:parse(update,/\n  en:(\[[^\n]*\]),/)
    };
  };
  assert.equal(draft.status,"draft-not-enabled");
  // Exercise both checkout conventions regardless of the runner's operating system.
  for(const [name,eol] of [["LF","\n"],["CRLF","\r\n"]]){
    const withEol=source=>normalize(source).replace(/\n/g,eol);
    assert.deepEqual(groups(withEol(backupSource),withEol(updateSource)),draft.groups,name);
  }
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,Object.values(draft.groups).flat().length);
    assert.ok(values.every(value=>typeof value==="string"&&value.trim()));
  }
});

test("active language picker, native language allowlist and tray labels remain in parity",()=>{
  const commands=readFileSync(new URL("../src-tauri/src/commands.rs",import.meta.url),"utf8");
  const tray=readFileSync(new URL("../src-tauri/src/tray_locale.rs",import.meta.url),"utf8");
  const body=(source,marker)=>{
    const start=source.indexOf(marker),end=source.indexOf("\n}",start);
    assert.ok(start>=0&&end>start,marker);
    return source.slice(start,end);
  };
  const expected=LANGUAGES.map(({code})=>code).sort();
  const native=[...body(commands,"fn supported_language(").matchAll(/"([a-z]{2})"/g)].map(m=>m[1]).sort();
  const trayCodes=[...body(tray,"pub fn labels(").matchAll(/^\s*"([a-z]{2})" => \[/gm)].map(m=>m[1]).sort();
  assert.deepEqual(native,expected);
  assert.deepEqual(trayCodes,expected);
});

test("password and capture candidate catalogs cover exact live source copy without enabling unfinished locales",async()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-password-capture-candidates.json",import.meta.url),"utf8"));
  const {cloudPasswordChangeCopy,cloudPasswordMismatch}=await import("../src/lib/cloudPasswordChangeCopy.ts");
  const {allDisplaysCopy}=await import("../src/lib/allDisplaysCopy.ts");
  const {recordingDiskCopy}=await import("../src/lib/recordingDiskCopy.ts");
  const {frameRateCopy}=await import("../src/lib/frameRateCopy.ts");
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.groups,{
    password:[...cloudPasswordChangeCopy.en,cloudPasswordMismatch.en],
    capture:[allDisplaysCopy.en,recordingDiskCopy.en,frameRateCopy.en]
  });
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  const keys=Object.values(draft.groups).flat();
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,keys.length);
    for(const [index,value] of values.entries()){
      assert.equal(typeof value,"string");
      assert.ok(value.trim(),code+": "+keys[index]);
      assert.notEqual(value,keys[index],code+": untranslated "+keys[index]);
    }
    assert.match(values[2],/15/);
    assert.equal(values[8].split(" / ").length,3);
  }
  for(const {code} of LANGUAGES){
    assert.equal(frameRateCopy[code].split(" / ").length,3,code+": FPS indicator groups");
  }
});

test("drag and quarantine draft translations match live source groups",async()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-media-recovery-candidates.json",import.meta.url),"utf8"));
  const {dragCopy}=await import("../src/lib/dragCopy.ts");
  const {quarantineCopy}=await import("../src/lib/quarantineCopy.ts");
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.groups,{
    drag:Object.values(dragCopy("en")),
    quarantine:Object.values(quarantineCopy("en"))
  });
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  const keys=Object.values(draft.groups).flat();
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,keys.length);
    for(const [index,value] of values.entries()){
      assert.equal(typeof value,"string");
      assert.ok(value.trim(),code+": "+keys[index]);
      assert.notEqual(value,keys[index],code+": untranslated "+keys[index]);
    }
  }
});

test("quarantine copy rejects inherited property names and falls back safely",async()=>{
  const {quarantineCopy}=await import("../src/lib/quarantineCopy.ts");
  const english=quarantineCopy("en");
  for(const code of ["__proto__","constructor","toString","hasOwnProperty","xx",""]){
    assert.deepEqual(quarantineCopy(code),english);
  }
  for(const {code} of LANGUAGES){
    assert.ok(Object.values(quarantineCopy(code)).every(value=>typeof value==="string"&&value.trim()));
  }
});

test("recording control draft translations match active source copy",async()=>{
  const draft=JSON.parse(readFileSync(new URL("../../../tools/localization-recording-controls-candidates.json",import.meta.url),"utf8"));
  const {proAudioCopy}=await import("../src/lib/proAudioCopy.ts");
  const {proTimelineCopy}=await import("../src/lib/proTimelineCopy.ts");
  const {recordingSetupCopy}=await import("../src/lib/recordingSetupCopy.ts");
  assert.equal(draft.status,"draft-not-enabled");
  assert.deepEqual(draft.groups,{
    audio:[...proAudioCopy("en")],
    timeline:[...proTimelineCopy("en")],
    setup:Object.values(recordingSetupCopy("en"))
  });
  assert.deepEqual(Object.keys(draft.locales),["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  const keys=Object.values(draft.groups).flat();
  for(const [code,values] of Object.entries(draft.locales)){
    assert.equal(normalizeLanguage(code),"en");
    assert.equal(values.length,keys.length);
    for(const [index,value] of values.entries()){
      assert.equal(typeof value,"string");
      assert.ok(value.trim(),code+": "+keys[index]);
      // Shared technical nouns such as Monitor are valid in some languages.
      if(index!==9) assert.notEqual(value,keys[index],code+": untranslated "+keys[index]);
    }
    assert.match(values[2],/MP4/);
    assert.match(values[2],/0\s*%/);
    assert.match(values[2],/100\s*%/);
    assert.match(values[11],/2×/);
  }
});

test("reference recovery, indexing and recording candidate labels match live source", async () => {
  const draft = JSON.parse(readFileSync(new URL("../../../tools/localization-reference-tools-candidates.json", import.meta.url), "utf8"));
  const {referenceToolsCopy} = await import("../src/lib/referenceToolsCopy.ts");
  assert.equal(draft.status, "draft-not-enabled");
  assert.deepEqual(draft.keys, Object.values(referenceToolsCopy("en")));
  assert.deepEqual(Object.keys(draft.locales), ["sv","da","nb","fi","et","lv","lt","hu","ro","bg","el","uk"]);
  for (const [code, values] of Object.entries(draft.locales)) {
    assert.equal(normalizeLanguage(code), "en");
    assert.equal(values.length, draft.keys.length);
    for (const [index, value] of values.entries()) {
      assert.equal(typeof value, "string");
      assert.ok(value.trim(), code + ": " + draft.keys[index]);
      assert.notEqual(value, draft.keys[index], code + ": untranslated " + draft.keys[index]);
    }
  }
  for (const {code} of LANGUAGES) {
    const values = Object.values(referenceToolsCopy(code));
    assert.equal(values.length, draft.keys.length);
    assert.ok(values.every(value => typeof value === "string" && value.trim()));
  }
});
