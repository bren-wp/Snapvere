// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Video, Monitor, AudioLines, Mic, MousePointer2, Gauge, Folder, Image, Check, X } from "lucide-react";
import { useLanguage } from "../lib/LanguageProvider";
import { profileBatchWorkspaceCopy } from "../lib/profileBatchWorkspaceCopy";
import { ipc } from "../lib/ipc";
import { embeddedSettingsWriter } from "../lib/recordingPreferenceQueue";
import { frameRateOptions, normalizeSettings } from "../windows/settings/preferences";
import type { Language } from "../lib/i18n";
import { PRO_PRESET_NAMES, profileSlots, profileSlotNames, profileSlotStates, validProfileName, safeProfile, presetProfile, type Profile, type PresetName } from "../lib/proProfiles";
import { proProfileCopy } from "../lib/proProfileCopy";

export default function ProRecordingProfiles({ ready, linux, language, onApplied }: {
  ready: boolean; linux: boolean;
  language: Language; onApplied?: (profile: Profile) => void;
}) {
  const copy = proProfileCopy(language);
  const { t } = useLanguage();
  const workspaceCopy = profileBatchWorkspaceCopy(language);
  const [selectedPreset,setSelectedPreset] = useState<PresetName>("tutorial");
  const [draft, setDraft] = useState<Partial<Profile>>({});
  const selected = safeProfile({ ...presetProfile(selectedPreset, linux), ...draft }, linux) ?? presetProfile(selectedPreset, linux);
  const edit = (patch: Partial<Profile>) => {
    const next = safeProfile({ ...selected, ...patch }, linux);
    if (next) setDraft(next);
  };
  const lock=useRef(false);
  const [slotsReady, setSlotsReady] = useState(false);
  const [startupSlot, setStartupSlot] = useState<number | null>(null);
  const [destinations, setDestinations] = useState<(string | null)[]>([]);
  const [slots, setSlots] = useState<(Profile | null)[]>(() => profileSlots(null));
  const [slotStates, setSlotStates] = useState(() => profileSlotStates([]));
  const [names, setNames] = useState<string[]>(() => profileSlotNames(null));
  const [nameDrafts, setNameDrafts] = useState<string[]>(() => profileSlotNames(null));
  const loadSlots = (raw: unknown) => {
    setSlots(profileSlots(raw));
    setSlotStates(profileSlotStates(raw));
    const next = profileSlotNames(raw);
    setNames(next);
    setNameDrafts(next);
  };
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    setSlotsReady(false);
    if (ready) void embeddedSettingsWriter.run(() => ipc.getRecordingProfiles())
      .then(value => {
        if (active) {
          loadSlots(value.slots);
          setStartupSlot(value.startupSlot ?? null);
          setDestinations(value.destinations ?? []);
          setSlotsReady(true);
        }
      })
      .catch(() => { if (active) setStatus(copy.failed); });
    return () => { active = false; };
  }, [ready, copy.failed]);
  const available = ready && slotsReady;
  const perform = async (fn: () => Promise<string>) => {
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    setStatus("");
    try { setStatus(await embeddedSettingsWriter.run(fn)); } catch { setStatus(copy.failed); }
    finally { lock.current=false; setBusy(false); }
  };
  const persist = async (index: number, profile: Profile | null) => {
    if (!available) throw new Error("Profiles are not available");
    loadSlots(await ipc.saveRecordingProfileSlot(index, profile));
    if (profile === null) {
      if (startupSlot === index) setStartupSlot(null);
      setDestinations(previous => previous.map((path, i) => i === index ? null : path));
    }
  };
  const apply = async (profile: Profile) => {
    await ipc.applyRecordingProfile(profile);
    onApplied?.(profile);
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
              return <button type="button" key={p} disabled={!available || busy}
                aria-pressed={selectedPreset===p} onClick={() => { setSelectedPreset(p); setDraft({}); }}
                className="snapvere-profile-card">
                <span className="snapvere-profile-card-icon"><Icon size={24} aria-hidden="true" /></span>
                <span className="snapvere-profile-card-copy"><strong>{copy[p]}</strong>
                  <span>{t("Quality")} {profile.recordQuality}</span>
                </span>
                <span className="snapvere-profile-card-metadata">
                  <span><Icon size={17} aria-hidden="true" />{profile.recordFormat.toUpperCase()}</span>
                  <span><Gauge size={17} aria-hidden="true" />{profile.recordFps} FPS</span>
                  {([
                    [profile.recordSystemAudio, "Record system audio", AudioLines],
                    [profile.recordMic, "Record microphone", Mic],
                    [profile.recordCursor, "Include the mouse cursor", MousePointer2],
                  ] as const).map(([enabled, label, StatusIcon]) => (
                    <span key={label} title={t(label)}>
                      <StatusIcon size={17} aria-hidden="true" />
                      <span className="sr-only">{t(label)}: {enabled ? "✓" : "✗"}</span>
                      {enabled ? <Check size={15} aria-hidden="true" /> : <X size={15} aria-hidden="true" />}
                    </span>
                  ))}
                </span>
              </button>;
            })}
          </div>
        </div>
        <div className="snapvere-profile-panel snapvere-profile-details" aria-label={workspaceCopy.details}>
          <h4>{workspaceCopy.details}</h4>
          <strong>{copy[selectedPreset]}</strong>
          <dl>
            <div><dt><Video size={18} aria-hidden="true" />{t("Format")}</dt><dd>
              <select aria-label={t("Format")} className="snapvere-dialog-input" disabled={!available || busy || linux}
                value={selected.recordFormat} onChange={event => edit({ recordFormat: event.target.value as Profile["recordFormat"] })}>
                {(["mp4", "gif"] as const).map(format => <option key={format} value={format}>{format.toUpperCase()}</option>)}
              </select>
            </dd></div>
            <div><dt><Monitor size={18} aria-hidden="true" />{t("Frame rate")}</dt><dd>
              <select aria-label={t("Frame rate")} className="snapvere-dialog-input" disabled={!available || busy}
                value={selected.recordFps} onChange={event => edit({ recordFps: Number(event.target.value) })}>
                {frameRateOptions(selected.recordFormat).map(fps => <option key={fps} value={fps}>{fps} FPS</option>)}
              </select>
            </dd></div>
            <div><dt><Gauge size={18} aria-hidden="true" />{t("Quality")}</dt><dd>
              <input aria-label={t("Quality")} type="number" min={30} max={100} step={1} className="snapvere-dialog-input"
                disabled={!available || busy} value={selected.recordQuality}
                onChange={event => edit({ recordQuality: event.target.valueAsNumber })} />
            </dd></div>
            {([
              ["recordCursor", "Include the mouse cursor", MousePointer2],
              ["recordMic", "Record microphone", Mic],
              ["recordSystemAudio", "Record system audio", AudioLines],
            ] as const).map(([key, label, Icon]) => <div key={key}>
              <dt><Icon size={18} aria-hidden="true" />{t(label)}</dt>
              <dd><input type="checkbox" aria-label={t(label)} checked={selected[key]}
                disabled={!available || busy || linux || (key !== "recordCursor" && selected.recordFormat === "gif")}
                onChange={event => edit({ [key]: event.target.checked })} /></dd>
            </div>)}
            <div><dt>{t("Stop after")}</dt><dd>
              <select aria-label={t("Stop after")} className="snapvere-dialog-input" disabled={!available || busy}
                value={selected.recordMaxSeconds} onChange={event => edit({ recordMaxSeconds: Number(event.target.value) })}>
                {[{ value: 0, label: t("Until stopped") }, { value: 300, label: `5 ${t("min")}` },
                  { value: 1800, label: `30 ${t("min")}` }, { value: 7200, label: `2 ${t("h")}` }]
                  .map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </dd></div>
          </dl>
          <button type="button" className="snapvere-btn-primary snapvere-profile-apply" disabled={!available || busy}
            onClick={() => void perform(async () => { await apply(selected); return copy.applied; })}>{copy.apply}</button>
        </div>
      </div>
      <div className="snapvere-profile-panel snapvere-profile-saved">
        <h4><Folder size={20} aria-hidden="true" />{workspaceCopy.saved} · {slotStates.filter(state => state !== "empty").length}/{slots.length}</h4>
        <div className="snapvere-profile-slots" aria-busy={ready && !slotsReady && !status}>
        {slots.map((item,i) => (
          <div key={i} className="snapvere-profile-slot">
            <span className="text-sm text-muted">{i+1} · {slotStates[i] === "unsupported" ? copy.unsupported : item ? `${item.recordFormat.toUpperCase()} · ${item.recordFps} FPS` : copy.empty}</span>
            {item && slotStates[i] === "ready" && <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
              <input aria-label={`${copy.profileName} ${i+1}`} placeholder={copy.profileName}
                className="snapvere-dialog-input flex-1" maxLength={160} value={nameDrafts[i]}
                disabled={!available || busy}
                onChange={event => setNameDrafts(previous => previous.map((name, index) => index === i ? event.target.value : name))} />
              <button type="button" className="snapvere-btn-secondary rounded-md px-2.5 py-1.5 text-xs"
                disabled={!available || busy || !validProfileName(nameDrafts[i].trim()) || nameDrafts[i].trim() === names[i]}
                onClick={() => void perform(async () => {
                  loadSlots(await ipc.renameRecordingProfileSlot(i, nameDrafts[i].trim()));
                  return copy.saved;
                })}>{copy.rename}</button>
            </div>}
            {slotStates[i] === "ready" && <div className="min-w-0 text-xs text-muted">
              <span className="block truncate" title={destinations[i] ?? copy.defaultDestination}>
                {destinations[i] ?? copy.defaultDestination}
              </span>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={!available || busy}
                  className="snapvere-btn-secondary rounded-md px-2.5 py-1.5 text-xs"
                  onClick={() => void perform(async () => {
                    if (!await ipc.setRecordingProfileDestination(i, true)) return "";
                    setDestinations((await ipc.getRecordingProfiles()).destinations);
                    return copy.saved;
                  })}>{copy.chooseDestination}</button>
                <button type="button" disabled={!available || busy || !destinations[i]}
                  className="snapvere-btn-secondary rounded-md px-2.5 py-1.5 text-xs"
                  onClick={() => void perform(async () => {
                    await ipc.setRecordingProfileDestination(i, false);
                    setDestinations((await ipc.getRecordingProfiles()).destinations);
                    return copy.saved;
                  })}>{copy.defaultDestination}</button>
              </div>
            </div>}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={!available||busy||!slotsReady||slotStates[i]==="unsupported"}
                onClick={() => void perform(async () => {
                  const snapshot = await ipc.getRecordingProfiles();
                  const profile = safeProfile(normalizeSettings(snapshot.current),linux);
                  if (!profile) throw new Error("Invalid profile");
                  await persist(i,profile);return copy.saved;
                })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.save}</button>
              <button type="button" disabled={!item||!available||busy||!slotsReady||slotStates[i]!=="ready"}
                onClick={() => void perform(async () => { const data=safeProfile(item,linux);if(!data)throw new Error("Invalid profile");await ipc.applySavedRecordingProfile(i);onApplied?.(data);return copy.applied; })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.apply}</button>
              <button type="button" disabled={!available || busy || slotStates[i] !== "ready" || !slotStates.includes("empty")}
                aria-label={`${copy.duplicate} ${i+1}`}
                onClick={() => void perform(async () => {
                  loadSlots(await ipc.duplicateRecordingProfileSlot(i));
                  setDestinations((await ipc.getRecordingProfiles()).destinations);
                  return copy.saved;
                })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">{copy.duplicate}</button>
              <button type="button" disabled={!available || busy || (slotStates[i] !== "ready" && startupSlot !== i)}
                aria-pressed={startupSlot === i} aria-label={`${startupSlot === i ? copy.clearStartup : copy.useStartup} ${i+1}`}
                onClick={() => void perform(async () => {
                  const next = startupSlot === i ? null : i;
                  await ipc.setStartupRecordingProfile(next);
                  setStartupSlot(next);
                  return copy.saved;
                })}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:border-accent disabled:opacity-50">
                {startupSlot === i ? copy.clearStartup : copy.useStartup}
              </button>
              <button type="button" disabled={!item||!available||busy||!slotsReady||slotStates[i]!=="ready"}
                onClick={() => void perform(async () => { await persist(i,null);return copy.cleared; })}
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
