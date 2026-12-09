// Snapvere by Brendigo
import BrandNotice from "../components/BrandNotice";
import { Fragment, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { SlidersHorizontal, Keyboard, Crop, Video, FolderOpen, ShieldCheck, Info, Volume2 } from "lucide-react";
import { load, type Store } from "@tauri-apps/plugin-store";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { ipc } from "../lib/ipc";
import { LANGUAGES, type Language } from "../lib/i18n";
import { useLanguage } from "../lib/LanguageProvider";
import { printScreenCopy } from "../lib/printScreenHelp";
import { referenceToolsCopy } from "../lib/referenceToolsCopy";
import type { ImageFormat, RecordFormat, PlatformCapabilities, LinuxAudioSnapshot } from "../lib/types";
import WindowFrame from "../components/WindowFrame";
import ProRecordingProfiles from "../components/ProRecordingProfiles";
import { STUDIO_ENABLED } from "../lib/edition";
import { proProfileCopy } from "../lib/proProfileCopy";
import { proAudioCopy } from "../lib/proAudioCopy";
import type { Profile } from "../lib/proProfiles";
import { DEFAULTS, frameRateOptions, normalizeSettings, reconcileEmbeddedSettings, type AppSettings } from "./settings/preferences";
import { Section, Row, Toggle, Segmented, HotkeyInput } from "./settings/SettingsControls";
import NamingSettings from "./settings/NamingSettings";
import PrivacySettings from "./settings/PrivacySettings";
import AboutSettings from "./settings/AboutSettings";
import { embeddedSettingsWriter } from "../lib/recordingPreferenceQueue";

type Tab =
  | "general"
  | "hotkeys"
  | "capture"
  | "recording"
  | "profiles"
  | "save"
  | "privacy"
  | "about";

// Match the website's capture-first product story while keeping all existing options.
const TABS: { id: Tab; label: string; icon: typeof SlidersHorizontal }[] = [
  { id: "capture", label: "Capture", icon: Crop },
  { id: "recording", label: "Recording", icon: Video },
  ...(STUDIO_ENABLED ? [{ id: "profiles" as const, label: "Recording profiles", icon: Video }] : []),
  { id: "save", label: "Save", icon: FolderOpen },
  { id: "hotkeys", label: "Hotkeys", icon: Keyboard },
  { id: "general", label: "General", icon: SlidersHorizontal },
  { id: "privacy", label: "Privacy", icon: ShieldCheck },
  { id: "about", label: "About", icon: Info },
];

const TAB_DESCRIPTIONS: Record<Tab, string> = {
  capture: "Choose the format and quality of your screenshots.",
  recording: "Control video quality, audio sources and capture limits.",
  profiles: "",
  save: "Choose where captures are saved.",
  hotkeys: "Customize keyboard shortcuts for quick capture and recording.",
  general: "Make Snapvere feel right on your desktop.",
  privacy: "Review your privacy and storage controls.",
  about: "Version, product information, licensing and diagnostics.",
};

export type EmbeddedSettingsTab = Exclude<Tab, "profiles">;
export default function Settings({ embeddedTab }: { embeddedTab?: EmbeddedSettingsTab } = {}) {
  const embedded = embeddedTab !== undefined;
  const tabs = embedded ? TABS.filter(item => item.id !== "profiles") : TABS;
  const { language, changeLanguage, t } = useLanguage();
  const profileCopy = proProfileCopy(language);
  const tabLabel = (item: { id: Tab; label: string }) => item.id === "profiles" ? profileCopy.title : t(item.label);
  const [tab, setTab] = useState<Tab>(() => {
    if (embeddedTab) return embeddedTab;
    const requested = new URLSearchParams(window.location.hash.split("?")[1] ?? "").get("tab");
    return requested === "recording" || requested === "save" || requested === "about" || requested === "general" || (STUDIO_ENABLED && requested === "profiles") ? requested : "capture";
  });
  const [s, setS] = useState<AppSettings>(DEFAULTS);
  const [store, setStore] = useState<Store | null>(null);
  const [embeddedReady, setEmbeddedReady] = useState(false);
  const [embeddedBusy, setEmbeddedBusy] = useState(false);
  const embeddedWrite = useRef(false);
  const embeddedRevision = useRef(0);
  const embeddedWriteFailed = useRef(false);
  const [autostart, setAutostart] = useState(false);
  const [autostartBusy, setAutostartBusy] = useState(true);
  const [captureHotkeyActive, setCaptureHotkeyActive] = useState<string | null>(null);
  const [hotkeyRegistrationChecked, setHotkeyRegistrationChecked] = useState(false);
  const hotkeyOperation = useRef(false);
  const [hotkeyBusy, setHotkeyBusy] = useState(false);
  const printHelp = printScreenCopy(language);
  const [notice, setNotice] = useState<string | null>(null);
  const [platform, setPlatform] = useState<PlatformCapabilities | null>(null);
  const linuxGifOnly = platform?.os === "linux";
  const [audioDevices, setAudioDevices] = useState<LinuxAudioSnapshot | null>(null);
  const [audioBusy, setAudioBusy] = useState(false);
  const [audioMic, setAudioMic] = useState("");
  const [audioMonitor, setAudioMonitor] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (embedded) return;
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void listen<"capture" | "recording" | "profiles" | "save" | "about" | "general">("snapvere:settings-tab", ({ payload }) => {
      if (payload === "capture" || payload === "recording" || payload === "save" || payload === "about" || payload === "general" || (STUDIO_ENABLED && payload === "profiles")) {
        setTab(payload);
        setNotice(null);
        setStatus(null);
      }
    }).then((stop) => {
      if (disposed) stop(); else unlisten = stop;
    }).catch((error) => console.error("Could not navigate to settings tab", error));
    return () => { disposed = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    void ipc.getPlatformCapabilities().then(setPlatform).catch((error) => {
      void error;
      setNotice(t("Could not load settings:"));
    });
  }, []);

  useEffect(() => {
    if (embedded) {
      let active = true;
      void embeddedSettingsWriter.run(() => ipc.getCaptureRecordingSettings()).then(async value => {
        const loaded = normalizeSettings(value);
        const shortcuts = await ipc.activeHotkeys().catch(() => null);
        const startup = await ipc.getStartupPreference().catch(() => null);
        if (!active) return;
        if (shortcuts) {
          setCaptureHotkeyActive(shortcuts[0]);
          setHotkeyRegistrationChecked(true);
          loaded.hotkey = shortcuts[0] ? prettyAccel(shortcuts[0]) : "—";
          loaded.recordHotkey = shortcuts[1] ? prettyAccel(shortcuts[1]) : "—";
        } else {
          loaded.hotkey = "—";
          loaded.recordHotkey = "—";
        }
        if (startup !== null) { setAutostart(startup); setAutostartBusy(false); }
        setS(loaded);
        setEmbeddedReady(true);
      }).catch(() => { if (active) setNotice(t("Could not load settings:")); });
      return () => { active = false; };
    }
    (async () => {
      const st = await load("settings.json", { autoSave: true, defaults: {} });
      // Parallel, bounded reads: a bad/old settings.json must not break the UI.
      const values = await Promise.all(
        (Object.keys(DEFAULTS) as (keyof AppSettings)[]).map(async (key) => [key, await st.get(key)] as const),
      );
      const loaded = normalizeSettings(Object.fromEntries(values));
      // Migrate only the retired appearance preference, without resetting the store.
      if (values.some(([key, value]) => key === "theme" && value === "light")) {
        try {
          await st.set("theme", loaded.theme);
          await st.save();
        } catch (error) {
          setNotice(`${t("Could not save setting:")} ${String(error)}`);
        }
      }
      // Ako je zeljeni hotkey zauzet, jezgra registrira fallback — prikazi STVARNO stanje.
      try {
        const [capture, record] = await ipc.activeHotkeys();
        setCaptureHotkeyActive(capture);
        setHotkeyRegistrationChecked(true);
        loaded.hotkey = capture ? prettyAccel(capture) : "—";
        loaded.recordHotkey = record ? prettyAccel(record) : "—";
      } catch {
        loaded.hotkey = "—";
        loaded.recordHotkey = "—";
      }
      // Publish the store only with the loaded settings, never with defaults.
      setS(loaded);
      setStore(st);
      try {
        setAutostart(await isEnabled());
      } catch (error) {
        setNotice(`${t("Could not load settings:")} ${String(error)}`);
      } finally {
        setAutostartBusy(false);
      }
    })().catch((error) => setNotice(`${t("Could not load settings:")} ${String(error)}`));
  }, []);

  async function refreshAudioDevices() {
    setAudioBusy(true);
    try {
      const snapshot = await ipc.listLinuxAudioDevices();
      setAudioDevices(snapshot);
      setAudioMic(snapshot?.microphone ?? "");
      setAudioMonitor(snapshot?.monitor ?? "");
    } catch (error) {
      setAudioDevices(null);
      setNotice(t("Could not load settings:"));
      void error;
    } finally {
      setAudioBusy(false);
    }
  }

  useEffect(() => {
    if (tab === "recording" && platform?.linuxAudioPicker) void refreshAudioDevices();
  }, [tab, platform?.linuxAudioPicker]);

  async function saveAudioDevices() {
    if (!audioDevices || audioBusy) return;
    setAudioBusy(true);
    try {
      await ipc.selectLinuxAudioDevices(audioDevices.cookie, audioMic || null, audioMonitor || null);
      setNotice(null);
      await refreshAudioDevices();
    } catch (error) {
      setNotice(t("Could not save setting:"));
      void error;
      await refreshAudioDevices();
    } finally {
      setAudioBusy(false);
    }
  }

  function set<K extends keyof AppSettings>(key: K, val: AppSettings[K]) {
    if (embedded) {
      if (!embeddedReady || embeddedWrite.current) return;
      const revision = ++embeddedRevision.current;
      // The control remains responsive while Rust serializes persistence.
      setS(prev => normalizeSettings({ ...prev, [key]: val }));
      void embeddedSettingsWriter.enqueue(key, val)
        .catch(() => { embeddedWriteFailed.current = true; })
        .then(async () => {
          if (revision !== embeddedRevision.current) return;
          await embeddedSettingsWriter.idle();
          if (revision !== embeddedRevision.current) return;
          // Reconcile dependent values and failed writes with the native store.
          const failed = embeddedWriteFailed.current;
          try {
            const snapshot = await embeddedSettingsWriter.run(() => ipc.getCaptureRecordingSettings());
            if (revision !== embeddedRevision.current) return;
            if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new Error("Invalid settings snapshot");
            setS(prev => reconcileEmbeddedSettings(snapshot, prev));
            embeddedWriteFailed.current = false;
            setNotice(failed ? t("Could not save setting:") : null);
          } catch {
            if (revision !== embeddedRevision.current) return;
            setEmbeddedReady(false);
            setNotice(t("Could not load settings:"));
          }
        });
      return;
    }
    if (!store) {
      setNotice(t("Settings are not ready yet. Try again."));
      return;
    }
    setS((prev) => ({ ...prev, [key]: val }));
    void store.set(key, val).catch((error) => setNotice(`${t("Could not save setting:")} ${String(error)}`));
  }

  // Save a hotkey only after the operating system has accepted it. On failure,
  // the native service attempts to restore the previous binding.
  const applyHotkey = async (key: "hotkey" | "recordHotkey", accelerator: string) => {
    if (!(store || embeddedReady) || hotkeyOperation.current) return;
    hotkeyOperation.current = true;
    setHotkeyBusy(true);
    setStatus(null);
    try {
      if (key === "hotkey") await ipc.updateHotkey(accelerator);
      else await ipc.updateRecordHotkey(accelerator);
      const [capture, recording] = await ipc.activeHotkeys();
      setCaptureHotkeyActive(capture);
      setHotkeyRegistrationChecked(true);
      const active = key === "hotkey" ? capture : recording;
      setS(prev => ({
        ...prev,
        hotkey: capture ? prettyAccel(capture) : "—",
        recordHotkey: recording ? prettyAccel(recording) : "—",
      }));
      // A completed IPC invocation alone is not confirmation of the native binding.
      if (!active || prettyAccel(active).toLowerCase() !== prettyAccel(accelerator).toLowerCase()) {
        setNotice(`${t("Shortcut was not changed:")} ${active ? prettyAccel(active) : "—"}`);
        return;
      }
      // Both native entrypoints have already persisted the accepted binding.
      setNotice(null);
      setStatus(t(key === "hotkey" ? "Screenshot shortcut updated." : "Recording shortcut updated."));
    } catch (error) {
      const current = await ipc.activeHotkeys().catch(() => null);
      if (current) {
        setCaptureHotkeyActive(current[0]);
        setHotkeyRegistrationChecked(true);
        setS(state => ({
          ...state,
          hotkey: current[0] ? prettyAccel(current[0]) : "—",
          recordHotkey: current[1] ? prettyAccel(current[1]) : "—",
        }));
      } else {
        setCaptureHotkeyActive(null);
        setHotkeyRegistrationChecked(false);
        setS(state => ({ ...state, hotkey: "—", recordHotkey: "—" }));
      }
      setNotice(`${t("Shortcut was not changed:")} ${String(error)}`);
    } finally {
      hotkeyOperation.current = false;
      setHotkeyBusy(false);
    }
  };

  useEffect(() => {
    // A shared user profile can contain Windows MP4 preferences; persist an
    // explicit Linux-safe GIF selection so tray and overlay agree with Settings.
    if (linuxGifOnly && store && s.recordFormat !== "gif") {
      set("recordFormat", "gif");
    }
  }, [linuxGifOnly, store, s.recordFormat]);

  useEffect(() => {
    if (store && (linuxGifOnly || s.recordFormat === "gif") && s.recordFps > 50) {
      set("recordFps", 50);
    }
  }, [linuxGifOnly, store, s.recordFormat, s.recordFps]);

  const onProfileApplied = (profile: Profile) => setS((prev) => ({ ...prev, ...profile }));

  const toggleAutostart = async (on: boolean) => {
    if (embedded) {
      if (!embeddedReady || autostartBusy) return;
      setAutostartBusy(true);
      try { await ipc.setStartupPreference(on); setAutostart(on); setNotice(null); }
      catch { setNotice(t("Could not change startup preference:")); }
      finally { setAutostartBusy(false); }
      return;
    }
    if (!store || autostartBusy) {
      setNotice(t("Settings are not ready yet. Try again."));
      return;
    }
    const previous = autostart;
    setAutostartBusy(true);
    try {
      if (on) await enable();
      else await disable();
      // The explicit opt-out must survive a restart immediately.
      await store.set("autostart", on);
      await store.save();
      setAutostart(on);
      setNotice(null);
    } catch (error) {
      try {
        if (previous) await enable();
        else await disable();
        await store.set("autostart", previous);
        await store.save();
        setAutostart(previous);
        setNotice(`${t("Could not change startup preference:")} ${String(error)}`);
      } catch (restoreError) {
        setNotice(`${t("Could not restore startup:")} ${String(restoreError)}`);
      }
    } finally {
      setAutostartBusy(false);
    }
  };

  const pickFolder = async () => {
    try {
      if (embedded) {
        if (!embeddedReady || embeddedWrite.current) return;
        embeddedWrite.current = true;
        setEmbeddedBusy(true);
        try {
          await embeddedSettingsWriter.idle();
          const dir = await ipc.chooseCaptureDestination();
          if (dir !== null) setS(prev => ({ ...prev, saveFolder: dir }));
        } finally { embeddedWrite.current = false; setEmbeddedBusy(false); }
        return;
      }
      const dir = await openDialog({ directory: true, multiple: false });
      if (typeof dir === "string") set("saveFolder", dir);
    } catch (error) {
      setNotice(`${t("Could not select capture folder:")} ${String(error)}`);
    }
  };

  // Arrow keys navigate only the settings sidebar, never hotkey input fields.
  const onSidebarKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>("button[data-settings-tab]");
    if (!button) return;
    const current = tabs.findIndex((item) => item.id === button.dataset.settingsTab);
    if (current < 0) return;
    let next = current;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (current + 1) % tabs.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (current - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    setTab(tabs[next].id);
    setNotice(null);
    setStatus(null);
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-settings-tab]")[next]?.focus();
  };

  const body = (
      <div className="snapvere-settings-layout flex min-h-0 flex-1" data-embedded={embedded}>
        <nav
          aria-label={t("Settings")}
          onKeyDown={onSidebarKeyDown}
          className="snapvere-settings-sidebar flex w-48 shrink-0 flex-col gap-1 overflow-y-auto border-r border-white/10 bg-elevated/20 p-3"
        >
          {tabs.map((item) => (
            <Fragment key={item.id}>
              {(item.id === "capture" || item.id === "general") && (
                <div className="snapvere-section-eyebrow snapvere-settings-group-label">
                  {item.id === "capture" ? t("Capture tools") : t("Application")}
                </div>
              )}
              <button
                type="button"
                data-settings-tab={item.id}
                onClick={() => { setTab(item.id); setNotice(null); setStatus(null); }}
                aria-current={tab === item.id ? "page" : undefined}
                aria-label={`${tabLabel(item)} ${language === "en" ? "settings" : t("Settings")}`}
                className={`snapvere-settings-tab flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-accent ${
                  tab === item.id ? "bg-accent text-white" : "text-muted hover:bg-elevated hover:text-text"
                }`}
              >
                <item.icon size={17} strokeWidth={1.8} aria-hidden="true" className="shrink-0" />
                <span>{tabLabel(item)}</span>
              </button>
            </Fragment>
          ))}
        </nav>

        <div className="snapvere-settings-content min-h-0 flex-1 overflow-auto p-6">
          {embedded && !embeddedReady && !notice && <p role="status">{t("Loading…")}</p>}
          {tab !== "profiles" && <div className="snapvere-settings-heading">
            <p className="snapvere-section-eyebrow">{t("PREFERENCES")} / {t(TABS.find((item) => item.id === tab)?.label ?? tab).toLocaleUpperCase(language)}</p>
            <p>{t(TAB_DESCRIPTIONS[tab])}</p>
          </div>}
          {notice && <BrandNotice severity="error" className="mb-4">{notice}</BrandNotice>}
          {status && <BrandNotice className="mb-4">{status}</BrandNotice>}
        <div className={embedded ? "snapvere-embedded-settings-controls" : "contents"} inert={embedded && (!embeddedReady || embeddedBusy || !platform)}>
        {tab === "general" && (
          <Section title={t("General")}>
            <Row label={t("Language")} hint={t("Choose the interface language.")}>
              <select
                value={language}
                aria-label={t("Language")}
                onChange={(event) => {
                  void changeLanguage(event.target.value as Language)
                    .catch((error) => setNotice(`${t("Could not change language:")} ${String(error)}`));
                }}
                className="min-w-44 rounded-lg border border-border bg-bg px-3 py-2 text-sm text-text outline-none focus:border-accent focus:ring-2 focus:ring-accent"
              >
                {LANGUAGES.map(({ code, label }) => (
                  <option key={code} value={code}>{label}</option>
                ))}
              </select>
            </Row>
            <Row
              label={t("Launch on startup")}
              hint={linuxGifOnly ? undefined : t("Start Snapvere when you sign in (on by default).")}
            >
              <Toggle label={t("Launch on startup")} checked={autostart} onChange={toggleAutostart} disabled={!(store || embeddedReady) || autostartBusy} />
            </Row>
          </Section>
        )}

        {tab === "hotkeys" && (
          <Section title={t("Hotkeys")}>
            <Row label={t("Region capture")} hint={t("Select an area of the screen.")}>
              <HotkeyInput
                label={t("Screenshot shortcut")}
                value={s.hotkey}
                disabled={!(store || embeddedReady) || hotkeyBusy}
                onChange={(accel) => void applyHotkey("hotkey", accel)}
              />
            </Row>
            <div className="rounded-xl border border-border/70 bg-elevated/30 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p role="status" aria-live="polite" className="min-w-0 flex-1 text-muted">
                  {hotkeyRegistrationChecked
                    ? captureHotkeyActive?.toLowerCase() === "printscreen"
                      ? printHelp.active
                      : printHelp.blocked
                    : t("Loading…")}
                </p>
                <button
                  type="button"
                  disabled={!(store || embeddedReady) || hotkeyBusy || !hotkeyRegistrationChecked || captureHotkeyActive?.toLowerCase() === "printscreen"}
                  onClick={() => void applyHotkey("hotkey", "PrintScreen")}
                  className="rounded-lg border border-border px-3 py-2 font-medium text-text hover:bg-elevated focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {printHelp.enable}
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-muted">{printHelp.startup}</p>
            </div>
            <Row
              label={t("Screen recording")}
              hint={t("Choose an area and use the shortcut again to stop recording.")}
            >
              <HotkeyInput
                label={t("Recording shortcut")}
                value={s.recordHotkey}
                disabled={!(store || embeddedReady) || hotkeyBusy}
                onChange={(accel) => void applyHotkey("recordHotkey", accel)}
              />
            </Row>
            <p className="mt-3 text-xs leading-relaxed text-muted">
              {t("Click a field and press your shortcut. Changes apply immediately.")}
              <br />
              <span className="text-muted/80">
                {t(linuxGifOnly ? "This shortcut was not detected. Try another key combination." : "The Fn key may be handled by your keyboard. Choose a shortcut Windows can detect.")}
              </span>
            </p>
          </Section>
        )}

        {tab === "capture" && (
          <Section title={t("Capture")}>
            <Row label={t("Default format")} hint={t("Choose the file format for new screenshots.")}>
              <Segmented
                value={s.format}
                options={[
                  { v: "png", l: "PNG" },
                  { v: "jpg", l: "JPG" },
                  { v: "webp", l: "WebP" },
                ]}
                onChange={(v) => set("format", v as ImageFormat)}
              />
            </Row>
            <Row label={`${t("Quality")} (${s.quality})`}>
              <input
                type="range"
                min={50}
                max={100}
                value={s.quality}
                aria-label={t("Quality")}
                disabled={s.format === "png"}
                onChange={(e) => set("quality", +e.target.value)}
                className="w-48"
              />
            </Row>
            {s.format === "png" && <p className="text-xs text-muted">{t("PNG is lossless; quality does not apply.")}</p>}
          </Section>
        )}

        {tab === "recording" && (
          <Section title={t("Recording")}>
            <section className="snapvere-recording-settings-card" aria-label={referenceToolsCopy(language).output}>
              <h2><Video size={24} aria-hidden="true" />{referenceToolsCopy(language).output}</h2>
            <Row label={t("Format")} hint={t("MP4 supports video and audio; GIF is silent.")}>
              <Segmented
                value={linuxGifOnly ? "gif" : s.recordFormat}
                disabledValues={linuxGifOnly ? ["mp4"] : []}
                options={[
                  { v: "mp4", l: "MP4" },
                  { v: "gif", l: "GIF" },
                ]}
                onChange={(v) => set("recordFormat", v as RecordFormat)}
              />
            </Row>
            <Row label={t("Frame rate")} hint={t("Higher frame rates provide smoother video.")}>
              <select
                aria-label={t("Frame rate")}
                className="snapvere-dialog-input w-32"
                value={String(linuxGifOnly || s.recordFormat === "gif" ? Math.min(s.recordFps, 50) : s.recordFps)}
                onChange={(event) => set("recordFps", Number(event.target.value))}
              >
                {frameRateOptions(linuxGifOnly ? "gif" : s.recordFormat).map(fps => (
                  <option key={fps} value={fps}>{fps} FPS</option>
                ))}
              </select>
            </Row>
            <Row
              label={`${t("Quality")} (${s.recordQuality})`}
              hint={t(linuxGifOnly || s.recordFormat === "gif"
                ? "GIF exports are limited to 960 px and 256 colors per frame."
                : "Controls the video bitrate.")}
            >
              <input
                type="range"
                min={30}
                max={100}
                value={s.recordQuality}
                aria-label={t("Quality")}
                onChange={(e) => set("recordQuality", +e.target.value)}
                className="w-48"
              />
            </Row>
            </section>
            <section className="snapvere-recording-settings-card" aria-label={referenceToolsCopy(language).inputs}>
              <h2><Volume2 size={24} aria-hidden="true" />{referenceToolsCopy(language).inputs}</h2>
            <Row label={t("Include the mouse cursor")}>
              <Toggle
                label={t("Include the mouse cursor")}
                checked={!linuxGifOnly && s.recordCursor}
                disabled={linuxGifOnly}
                onChange={(v) => set("recordCursor", v)}
              />
            </Row>
            <Row
              label={t("Record microphone")}
              hint={t("Uses the default microphone; adjustable before each recording.")}
            >
              <Toggle
                label={t("Record microphone")}
                checked={!linuxGifOnly && s.recordFormat === "mp4" && s.recordMic}
                disabled={linuxGifOnly || s.recordFormat === "gif"}
                onChange={(v) => set("recordMic", v)}
              />
            </Row>
            <Row
              label={t("Record system audio")}
              hint={t("Record sound played by the system (MP4 only).")}
            >
              <Toggle
                label={t("Record system audio")}
                checked={!linuxGifOnly && s.recordFormat === "mp4" && s.recordSystemAudio}
                disabled={linuxGifOnly || s.recordFormat === "gif"}
                onChange={(v) => set("recordSystemAudio", v)}
              />
            </Row>
            </section>
            {STUDIO_ENABLED && platform?.os === "windows" && s.recordFormat === "mp4" && (
              <>
                <Row label={proAudioCopy(language)[0]} hint={proAudioCopy(language)[2]}>
                  <div className="flex items-center gap-2">
                    <input type="range" min={0} max={200} step={5} value={s.proMicGain}
                      aria-label={proAudioCopy(language)[0]} disabled={!(store || embeddedReady) || !s.recordMic}
                      onChange={event => set("proMicGain", Number(event.target.value))}
                      className="w-28 accent-accent" />
                    <output className="w-12 text-right text-xs tabular-nums">{s.proMicGain}%</output>
                  </div>
                </Row>
                <Row label={proAudioCopy(language)[1]} hint={proAudioCopy(language)[2]}>
                  <div className="flex items-center gap-2">
                    <input type="range" min={0} max={200} step={5} value={s.proSystemGain}
                      aria-label={proAudioCopy(language)[1]} disabled={!(store || embeddedReady) || !s.recordSystemAudio}
                      onChange={event => set("proSystemGain", Number(event.target.value))}
                      className="w-28 accent-accent" />
                    <output className="w-12 text-right text-xs tabular-nums">{s.proSystemGain}%</output>
                  </div>
                </Row>
              </>
            )}
            {platform?.linuxAudioPicker && audioDevices && (
              <>
                <Row label={t("Record microphone")}>
                  <select aria-label={t("Record microphone")} disabled={audioBusy}
                    className="max-w-xs rounded-lg border border-border bg-elevated px-3 py-1.5 text-sm"
                    value={audioMic} onChange={(event) => setAudioMic(event.target.value)}>
                    <option value="">—</option>
                    {audioDevices.devices.filter((device) => device.role === "microphone").map((device) => (
                      <option key={device.serial} value={device.serial}>{device.name}</option>
                    ))}
                  </select>
                </Row>
                <Row label={t("Record system audio")}>
                  <select aria-label={t("Record system audio")} disabled={audioBusy}
                    className="max-w-xs rounded-lg border border-border bg-elevated px-3 py-1.5 text-sm"
                    value={audioMonitor} onChange={(event) => setAudioMonitor(event.target.value)}>
                    <option value="">—</option>
                    {audioDevices.devices.filter((device) => device.role === "monitor").map((device) => (
                      <option key={device.serial} value={device.serial}>{device.name}</option>
                    ))}
                  </select>
                </Row>
                <Row label={t("Save")}>
                  <div className="flex gap-2">
                    <button disabled={audioBusy} onClick={() => void refreshAudioDevices()}
                      className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-elevated">
                      {t("Change")}
                    </button>
                    <button disabled={audioBusy} onClick={() => void saveAudioDevices()}
                      className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-elevated">
                      {t("Save")}
                    </button>
                  </div>
                </Row>
              </>
            )}
            <Row
              label={t("Stop after")}
              hint={t("Choose a stop time or record until manually stopped.")}
            >
              <Segmented
                value={String(s.recordMaxSeconds)}
                options={[
                  { v: "300", l: `5 ${t("min")}` },
                  { v: "1800", l: `30 ${t("min")}` },
                  { v: "7200", l: `2 ${t("h")}` },
                  { v: "0", l: t("Until stopped") },
                ]}
                onChange={(v) => set("recordMaxSeconds", Number(v))}
              />
            </Row>
            {linuxGifOnly && (
              <p className="text-xs text-muted" role="status">
                {t("On Linux, silent GIF recording is available. MP4, audio and recorded cursor are not supported.")}
              </p>
            )}
            {(linuxGifOnly || s.recordFormat === "gif") && (
              <p className="text-xs text-muted">
                {t("GIF exports are limited to 960 px and 256 colors per frame.")}
              </p>
            )}
          </Section>
        )}

        {STUDIO_ENABLED && tab === "profiles" && (
          <ProRecordingProfiles ready={!!platform && !!store} linux={linuxGifOnly}
            language={language} onApplied={onProfileApplied} />
        )}

        {tab === "save" && (
          <Section title={t("Save")}>
            <NamingSettings language={language} />
            <Row label={t("Folder")}>
              <div className="flex items-center gap-2">
                <code className="max-w-xs truncate rounded bg-elevated px-2 py-1 text-xs">{s.saveFolder}</code>
                <button onClick={pickFolder} className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-elevated">
                  {t("Change")}
                </button>
              </div>
            </Row>
          </Section>
        )}

        {tab === "privacy" && <PrivacySettings setNotice={setNotice} />}
        {tab === "about" && <AboutSettings linuxGifOnly={linuxGifOnly} setNotice={setNotice} embedded={embedded} />}
        </div>
      </div>
      </div>
  );
  return embedded ? body : <WindowFrame title="Settings">{body}</WindowFrame>;
}

/** "CmdOrCtrl+Shift+R" je Taurijev zapis; korisniku pokazujemo tipku koju stvarno pritišće. */
function prettyAccel(accel: string): string {
  const isMac = navigator.userAgent.includes("Mac");
  return accel.replace(/CmdOrCtrl/gi, isMac ? "Cmd" : "Ctrl").replace(/\bSuper\b/g, isMac ? "Cmd" : "Win");
}

