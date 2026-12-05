// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Video, Monitor, AudioLines, Mic, MousePointer2, Gauge, Folder, Image } from "lucide-react";
import { useLanguage } from "../lib/LanguageProvider";
import { profileBatchWorkspaceCopy } from "../lib/profileBatchWorkspaceCopy";
import type { Store } from "@tauri-apps/plugin-store";
import type { AppSettings } from "../windows/settings/preferences";
import type { Language } from "../lib/i18n";
import { PRO_PROFILE_KEY, PRO_PRESET_NAMES, profileSlots, safeProfile, presetProfile, type Profile, type PresetName } from "../lib/proProfiles";
import { proProfileCopy } from "../lib/proProfileCopy";

export default function ProRecordingProfiles({ store, current, linux, language, apply }: {
  store: Store | null; current: AppSettings; linux: boolean;
  language: Language; apply: (settings: Profile) => Promise<void>;
}) {
  const copy = proProfileCopy(language);
  const { t } = useLanguage();
  const workspaceCopy = profileBatchWorkspaceCopy(language);
  const [selectedPreset,setSelectedPreset] = useState<PresetName>("tutorial");
  const selected = presetProfile(selectedPreset,linux);
  const lock=useRef(false);
  const [slotsReady, setSlotsReady] = useState(false);
  const [slots, setSlots] = useState<(Profile | null)[]>(() => profileSlots(null));
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setSlotsReady(false);
    if (store) void store.get(PRO_PROFILE_KEY)
      .then(value => { if (active) { setSlots(profileSlots(value)); setSlotsReady(true); } })
      .catch(() => { if (active) setStatus(copy.failed); });
    return () => { active = false; };
  }, [store]);
  const perform = async (fn: () => Promise<string>) => {
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    setStatus("");
    try { setStatus(await fn()); } catch { setStatus(copy.failed); }
    finally { lock.current=false; setBusy(false); }
  };
  const persist = async (next: (Profile | null)[]) => {
    if (!store) throw new Error("Store is not available");
    await store.set(PRO_PROFILE_KEY, next);
    await store.save();
    setSlots(next);
  };
  return (
    <section className="snapvere-recording-profiles" aria-label={copy.title}>
      <h3 className="snapvere-profile-title">{copy.title}</h3>
      <p className="snapvere-profile-intro">{copy.description}</p>
      <div className="snapvere-profile-columns">
        <div className="snapvere-profile-panel">
          <h4>{workspaceCopy.presets} · {PRO_PRESET_NAMES.length}</h4>
          <div className="snapvere-profile-list">
            {PRO_PRESET_NAMES.map(p => {
              const profile=presetProfile(p,linux);
              const Icon=profile.recordFormat==="gif"?Image:Video;
              return <button type="button" key={p} disabled={!store || busy}
                aria-pressed={selectedPreset===p} onClick={() => setSelectedPreset(p)}
                className="snapvere-profile-card">
                <span className="snapvere-profile-card-icon"><Icon size={24} aria-hidden="true" /></span>
                <span className="snapvere-profile-card-copy"><strong>{copy[p]}</strong>
                  <span>{profile.recordFormat.toUpperCase()} · {profile.recordFps} FPS · {t("Quality")} {profile.recordQuality}</span>
                </span>
              </button>;
            })}
          </div>
        </div>
        <div className="snapvere-profile-panel snapvere-profile-details" aria-label={workspaceCopy.details}>
          <h4>{workspaceCopy.details}</h4>
          <strong>{copy[selectedPreset]}</strong>
          <dl>
            <div><dt><Video size={18} aria-hidden="true" />{t("Format")}</dt><dd>{selected.recordFormat.toUpperCase()}</dd></div>
            <div><dt><Monitor size={18} aria-hidden="true" />{t("Frame rate")}</dt><dd>{selected.recordFps} FPS</dd></div>
            <div><dt><Gauge size={18} aria-hidden="true" />{t("Quality")}</dt><dd>{selected.recordQuality}</dd></div>
            <div><dt><MousePointer2 size={18} aria-hidden="true" />{t("Include the mouse cursor")}</dt><dd>{selected.recordCursor?"✓":"—"}</dd></div>
            <div><dt><Mic size={18} aria-hidden="true" />{t("Record microphone")}</dt><dd>{selected.recordMic?"✓":"—"}</dd></div>
            <div><dt><AudioLines size={18} aria-hidden="true" />{t("Record system audio")}</dt><dd>{selected.recordSystemAudio?"✓":"—"}</dd></div>
          </dl>
          <button type="button" className="snapvere-btn-primary snapvere-profile-apply" disabled={!store || busy}
            onClick={() => void perform(async () => { await apply(selected); return copy.applied; })}>{copy.apply}</button>
        </div>
      </div>
      <div className="snapvere-profile-panel snapvere-profile-saved">
        <h4><Folder size={20} aria-hidden="true" />{workspaceCopy.saved} · {slots.filter(Boolean).length}/{slots.length}</h4>
        <div className="snapvere-profile-slots" aria-busy={!!store && !slotsReady && !status}>
        {slots.map((item,i) => (
          <div key={i} className="snapvere-profile-slot">
            <span className="text-sm text-muted">{i+1} · {item ? `${item.recordFormat.toUpperCase()} · ${item.recordFps} FPS` : copy.empty}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!store||busy||!slotsReady}
                onClick={() => void perform(async () => {
                  const profile = safeProfile(current,linux);
                  if (!profile) throw new Error("Invalid profile");
                  const next=[...slots];next[i]=profile;await persist(next);return copy.saved;
                })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.save}</button>
              <button type="button" disabled={!item||!store||busy||!slotsReady}
                onClick={() => void perform(async () => { const data=safeProfile(item,linux);if(!data)throw new Error("Invalid profile");await apply(data);return copy.applied; })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.apply}</button>
              <button type="button" disabled={!item||!store||busy||!slotsReady}
                onClick={() => void perform(async () => { const next=[...slots];next[i]=null;await persist(next);return copy.cleared; })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.clear}</button>
            </div>
          </div>
        ))}
        </div>
      </div>
      {linux && <p className="mt-3 text-xs text-muted">{copy.linux}</p>}
      {status && <p className="mt-3 text-xs text-muted" role="status" aria-live="polite">{status}</p>}
    </section>
  );
}
