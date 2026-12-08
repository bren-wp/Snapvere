// Snapvere by Brendigo
import BrandNotice from "../components/BrandNotice";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import {
  MousePointer2,
  Pipette,
  ArrowUpRight,
  Square,
  Circle,
  ListOrdered,
  Minus,
  PenTool,
  Highlighter,
  EyeOff,
  Droplets,
  Type,
  Undo2,
  Redo2,
  Copy,
  Save,
  FileDown,
} from "lucide-react";
import { ipc } from "../lib/ipc";
import { useLanguage } from "../lib/LanguageProvider";
import { readCapturePreferences } from "../lib/capturePreferencesStore";
import type { EditorTool, Point } from "../lib/types";
import { LAYER_COPY } from "../lib/editorLayerCopy";
import { ALIGNMENT_COPY } from "../lib/editorAlignmentCopy";
import { BLUR_COPY } from "../lib/editorBlurCopy";
import { alignLayers, canAlignLayers, finishLayerPointer, hitLayer, moveLayers, opaqueMaskBounds, renderEditorLayers, reorderLayer, type EditorLayer, type LayerAlignment } from "../lib/editorLayers";
import { commitProject, emptyProjectHistory, projectHistoryKey, readProjectHistory, redoProject, restoreProject, undoProject, writeProjectHistory } from "../lib/editorHistory";
import { fingerprintPortableSource, fingerprintProjectSource, projectStorageKey, recoveryStorageKey, readEditorPreferences, EDITOR_PREFERENCES_KEY, sampleEditorColor, createEditorProjectQueue, nextEditorNumber } from "../lib/editorProject";
import { RECOVERY_COPY, PREVIOUS_PROJECT_COPY } from "../lib/editorRecoveryCopy";
import { defaultTransform, outputGeometry, transformedPng, validImageDimensions, SOCIAL_IMAGE_PRESETS, socialImageTransform, isImageEffect, type TransformDraft } from "../lib/editorTransform";
import { transformCopy, socialImageCopy, imageEffectCopy } from "../lib/editorTransformCopy";
import { PROJECT_COPY } from "../lib/editorProjectCopy";
import { PORTABLE_PROJECT_COPY } from "../lib/portableProjectCopy";
import WindowFrame from "../components/WindowFrame";
import AnnotationTextDialog from "../components/AnnotationTextDialog";

type Tool = EditorTool | "redact" | "softBlur";
const TOOLS: { id: Tool; icon: typeof Square; label: string }[] = [
  { id: "select", icon: MousePointer2, label: "Select" },
  { id: "eyedropper", icon: Pipette, label: "Eyedropper" },
  { id: "arrow", icon: ArrowUpRight, label: "Arrow" },
  { id: "rect", icon: Square, label: "Rectangle" },
  { id: "ellipse", icon: Circle, label: "Ellipse" },
  { id: "step", icon: ListOrdered, label: "Numbered step" },
  { id: "line", icon: Minus, label: "Line" },
  { id: "pen", icon: PenTool, label: "Pen" },
  { id: "marker", icon: Highlighter, label: "Marker" },
  { id: "blur", icon: EyeOff, label: "Blur / redact" },
  { id: "softBlur", icon: Droplets, label: "Blur" },
  { id: "redact", icon: Square, label: "Opaque redaction" },
  { id: "text", icon: Type, label: "Text" },
];

const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#09bfd9", "#a855f7", "#ffffff", "#18181b"];

// One queue for all editor instances. Reopening must not overtake native
// persistence from a previous editor instance.
const queueProjectIO = createEditorProjectQueue();


export default function Editor({ pathB64, session = "", projectSource, onClose }: { pathB64: string; session?: string; projectSource?: string | null; onClose?: (session:string) => void }) {
  const { t, language } = useLanguage();
  const [layersLabel, redactLabel, visibleLabel, opacityLabel, upLabel, downLabel] = LAYER_COPY[language];
  const [saveProjectLabel, openProjectLabel, projectSaved, projectOpened, noProject, pixelationLabel] = PROJECT_COPY[language];
  const [exportProjectLabel, importProjectLabel, portableWarning] = PORTABLE_PROJECT_COPY[language];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseImg = useRef<HTMLImageElement | null>(null);
  const [ready, setReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [operation, setOperation] = useState<"save" | "export" | "copy" | "project" | null>(null);
  const operationLock = useRef(false);
  const beginOperation = (action: "save" | "export" | "copy" | "project") => {
    if (!ready || operationLock.current || drawing.current || drag.current || pendingText) return false;
    operationLock.current = true;
    setOperation(action);
    setNotice(null);
    return true;
  };
  const endOperation = () => {
    operationLock.current = false;
    setOperation(null);
  };

  const [tool, setTool] = useState<Tool>("arrow");
  const [preferences] = useState(() => {
    try { return readEditorPreferences(localStorage.getItem(EDITOR_PREFERENCES_KEY)); }
    catch { return readEditorPreferences(null); }
  });
  const [color, setColor] = useState(preferences.color);
  const [size, setSize] = useState(preferences.size);
  const [autosave, setAutosave] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState("");
  const [autosaveLabel, recoverLabel, recoveryUnavailable, recoverySaved, recoveryFailed] = RECOVERY_COPY[language];
  const fingerprint = useRef<{ image: HTMLImageElement; path: string; value: Promise<string> } | null>(null);
  const sourceFingerprint = (image: HTMLImageElement, path: string) => {
    // The native session may recover an existing bound key after a move.
    // Portable sidecars still use their independent decoded-pixel fingerprint.
    if (projectSource && /^[a-f0-9]{64}$/.test(projectSource)) return Promise.resolve(projectSource);
    if (fingerprint.current?.image === image && fingerprint.current.path === path) return fingerprint.current.value;
    const value = fingerprintProjectSource(image, path);
    fingerprint.current = { image, path, value };
    void value.catch(() => { if (fingerprint.current?.value === value) fingerprint.current = null; });
    return value;
  };

  const [history, setHistory] = useState(emptyProjectHistory);
  const {layers: annotations, transform} = history.present;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const alignmentCopy = ALIGNMENT_COPY[language];
  const blurLabel = BLUR_COPY[language];
  const draft = useRef<EditorLayer | null>(null);
  const drawing = useRef(false);
  const drag = useRef<{ start: Point; ids: Set<string>; preview: EditorLayer[] } | null>(null);
  const [pendingText, setPendingText] = useState<EditorLayer | null>(null);
  const [zoom, setZoom] = useState(preferences.zoom);
  const setTransform = (change: TransformDraft | ((previous: TransformDraft) => TransformDraft)) => {
    if (operationLock.current) return;
    setOutputPreview(null);
    setHistory(previous => commitProject(previous, {
      ...previous.present,
      transform: typeof change === "function" ? change(previous.present.transform) : change,
    }));
  };
  const [outputPreview, setOutputPreview] = useState<string | null>(null);
  const outputText = transformCopy(language);
  const socialText = socialImageCopy(language);
  const effectText = imageEffectCopy(language);
  const output = ready && baseImg.current ? outputGeometry(transform, baseImg.current.naturalWidth, baseImg.current.naturalHeight) : null;
  const step = useRef(0);
  const counter = useRef(0);
  const allocateNumber = (kind: "id" | "step") => {
    const occupied = new Set<number>();
    for (const state of [...history.past, history.present, ...history.future]) {
      for (const layer of state.layers) {
        if (kind === "id") occupied.add(Number(layer.id.slice(1)));
        else if (layer.tool === "step") occupied.add(Number(layer.text));
      }
    }
    const cursor = kind === "id" ? counter : step;
    cursor.current = nextEditorNumber(cursor.current, occupied);
    return cursor.current;
  };
  const uid = () => `a${allocateNumber("id")}`;

  const updateLayers = (change: (layers: EditorLayer[]) => EditorLayer[]) => {
    if (!operationLock.current) setHistory(previous => commitProject(previous, {...previous.present, layers:change(previous.present.layers)}));
  };

  // Učitaj sliku iz proslijeđene (base64) putanje.
  useEffect(() => {
    let active = true;
    setReady(false);
    setNotice(null);
    baseImg.current = null;
    fingerprint.current = null;
    setAutosave(false);
    setOutputPreview(null);
    setRecoveryNotice("");
    setPendingText(null);
    setHistory(emptyProjectHistory());
    setSelected(new Set());
    step.current = 0;
    counter.current = 0;
    draft.current = null;
    drawing.current = false;
    drag.current = null;
    let path = "";
    try {
      path = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(pathB64), c => c.charCodeAt(0)));
    } catch {
      setNotice(t("Could not open the image. Invalid capture reference."));
      return;
    }
    const img = new Image();
    img.onload = () => {
      if (!active || !canvasRef.current) return;
      if (!validImageDimensions(img.naturalWidth,img.naturalHeight)) {
        setNotice(t("The image could not be loaded. Check the saved file."));
        return;
      }
      baseImg.current = img;
      const c = canvasRef.current;
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      setReady(true);
    };
    img.onerror = () => { if (active) setNotice(t("The image could not be loaded. Check the saved file.")); };
    img.src = convertFileSrc(path);
    return () => {
      active = false;
      img.onload = null;
      img.onerror = null;
      // Invalidate queued writes and completion callbacks even on unmount.
      if (baseImg.current === img) baseImg.current = null;
      if (fingerprint.current?.image === img) fingerprint.current = null;
    };
  }, [pathB64, session, projectSource]);

  const redraw = useCallback(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!ctx || !baseImg.current) return;
    const layers = drag.current?.preview ?? annotations;
    try { renderEditorLayers(ctx, baseImg.current, draft.current ? [...layers, draft.current] : layers); }
    catch { setNotice(t("Could not export screenshot:")); }
  }, [annotations, t]);

  useEffect(() => {
    if (ready) redraw();
  }, [ready, redraw]);

  useEffect(() => {
    try { localStorage.setItem(EDITOR_PREFERENCES_KEY, JSON.stringify({color,size,zoom})); }
    catch { /* Preferences are optional; editing remains available. */ }
  }, [color,size,zoom]);

  // Opt in per opened source. Never overwrite the explicit Save project slot.
  useEffect(() => {
    if (!ready || !autosave || (!history.past.length && !history.future.length && !annotations.length)) return;
    const image = baseImg.current;
    if (!image) return;
    let active = true;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const source = await sourceFingerprint(image, pathB64);
          if (!active || image !== baseImg.current) return;
          const raw = writeProjectHistory(history, source, image.naturalWidth, image.naturalHeight);
          await queueProjectIO(() => active && image === baseImg.current, async () => {
            await ipc.storeEditorProject(source, true, raw, session);
            if (active && image === baseImg.current) setRecoveryNotice(recoverySaved);
          });
        } catch {
          if (active && image === baseImg.current) setRecoveryNotice(recoveryFailed);
        }
      })();
    }, 350);
    return () => { active = false; clearTimeout(timer); };
  }, [ready, autosave, history, pathB64, session, projectSource, recoverySaved, recoveryFailed]);

  useEffect(() => { setOutputPreview(null); }, [annotations, transform, pathB64]);

  // ── koordinate (CSS px → canvas px) ──
  const toCanvas = (e: React.MouseEvent): Point => {
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * c.width,
      y: ((e.clientY - r.top) / r.height) * c.height,
    };
  };

  const onDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !ready || pendingText || operationLock.current) return;
    const p = toCanvas(e);
    if (tool === "select") {
      const id = hitLayer(annotations, p);
      const ids = e.shiftKey ? new Set(selected) : id && selected.has(id) ? new Set(selected) : new Set<string>();
      if (id) {
        if (e.shiftKey && ids.has(id)) ids.delete(id);
        else ids.add(id);
      }
      setSelected(ids);
      if (id && ids.has(id) && !e.shiftKey) drag.current = { start: p, ids, preview: annotations };
      return;
    }
    if (tool === "eyedropper") {
      const ctx = canvasRef.current?.getContext("2d");
      if (ctx) {
        try {
          const picked = sampleEditorColor(ctx, p);
          if (picked) setColor(picked);
        } catch { /* A non-readable canvas must not sample original pixels. */ }
      }
      return;
    }
    if (tool === "text") {
      setPendingText({ id: uid(), tool: "text", color, size: size * 4, points: [p] });
      return;
    }
    if (tool === "step") {
      commit({ id: uid(), tool, color, size, points: [p], text: String(allocateNumber("step")) });
      return;
    }
    drawing.current = true;
    draft.current = { id: uid(), tool, color, size, points: [p, p] };
    redraw();
  };

  const onMove = (e: React.MouseEvent) => {
    if (drag.current) {
      const p = toCanvas(e);
      drag.current.preview = moveLayers(annotations, drag.current.ids, p.x - drag.current.start.x, p.y - drag.current.start.y);
      redraw();
      return;
    }
    if (!drawing.current || !draft.current) return;
    const p = toCanvas(e);
    if (draft.current.tool === "pen" || draft.current.tool === "marker") {
      if (draft.current.points.length >= 10000) return;
      draft.current.points.push(p);
    } else {
      draft.current.points[1] = p;
    }
    redraw();
  };

  const onUp = (e: React.MouseEvent) => {
    if (drag.current) {
      const p = toCanvas(e);
      const next = moveLayers(annotations, drag.current.ids, p.x - drag.current.start.x, p.y - drag.current.start.y);
      drag.current = null;
      updateLayers(() => next);
      redraw();
      return;
    }
    if (!drawing.current || !draft.current) return;
    drawing.current = false;
    const d = finishLayerPointer(draft.current, toCanvas(e));
    draft.current = null;
    commit(d);
  };

  const commit = (a: EditorLayer) => {
    if ((a.tool === "redact" || a.tool === "softBlur") && (a.points.length !== 2 || !canvasRef.current ||
      !opaqueMaskBounds(a.points[0], a.points[1], canvasRef.current.width, canvasRef.current.height))) {
      redraw();
      return;
    }
    updateLayers(prev => [...prev, a]);
    setSelected(new Set([a.id]));
  };

  const undo = () => { if (!operationLock.current && !drawing.current && !drag.current && !pendingText) { setHistory(undoProject); setSelected(new Set()); } };
  const doRedo = () => { if (!operationLock.current && !drawing.current && !drag.current && !pendingText) { setHistory(redoProject); setSelected(new Set()); } };

  const handleProject = async (action: "save" | "open" | "recover" | "previous" | "export" | "import") => {
    const image = baseImg.current;
    if (!image || !beginOperation("project")) return;
    const isCurrent = () => image === baseImg.current;
    try {
      const portable = action === "export" || action === "import";
      const source = portable ? await fingerprintPortableSource(image) : await sourceFingerprint(image, pathB64);
      if (image !== baseImg.current) return;
      const key = projectHistoryKey(source, action === "recover");
      if (action === "export") {
        const raw = writeProjectHistory(history, source, image.naturalWidth, image.naturalHeight);
        const saved = await queueProjectIO(isCurrent, () => ipc.exportEditorProject(source, raw, session));
        if (saved && image === baseImg.current) setNotice(projectSaved);
      } else if (action === "save") {
        const raw = writeProjectHistory(history, source, image.naturalWidth, image.naturalHeight);
        await queueProjectIO(isCurrent, () => ipc.storeEditorProject(source, false, raw, session));
        if (image === baseImg.current) setNotice(projectSaved);
      } else {
        const native = await queueProjectIO(isCurrent, () => action === "import" ? ipc.importEditorProject(source, session) : ipc.loadEditorProject(source, action === "recover", action === "previous", session));
        if (!isCurrent() || native === undefined || (action === "import" && native === null)) return;
        const raw = native ?? (action === "previous" ? null : localStorage.getItem(key) ?? localStorage.getItem(action === "recover" ? recoveryStorageKey(source) : projectStorageKey(source)));
        if (raw === null) { setNotice(action === "recover" ? recoveryUnavailable : noProject); return; }
        const loaded = readProjectHistory(raw, source, image.naturalWidth, image.naturalHeight);
        for (const layer of [...loaded.past, loaded.present, ...loaded.future].flatMap(state => state.layers)) {
          counter.current = Math.max(counter.current, Number(layer.id.slice(1)));
          if (layer.tool === "step") step.current = Math.max(step.current, Number(layer.text));
        }
        // Reopening never changes the original or silently discards current edits.
        setHistory(previous => restoreProject(previous, loaded));
        setSelected(new Set());
        setNotice(projectOpened);
      }
    } catch (error) {
      if (isCurrent()) setNotice(action === "recover" ? recoveryUnavailable : action === "open" || action === "previous" || action === "import" ? noProject : t("Could not save screenshot:"));
      console.error("Image project operation failed", error);
    } finally { endOperation(); }
  };

  // ── export ──
  const exportBase64 = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !baseImg.current) throw new Error("Image unavailable");
    renderEditorLayers(ctx, baseImg.current, annotations);
    const png = transformedPng(canvas, transform);
    if (!png.startsWith("data:image/png;base64,")) throw new Error("PNG export failed");
    return png.slice("data:image/png;base64,".length);
  };
  const previewOutput = () => {
    if (!beginOperation("export")) return;
    try { setOutputPreview("data:image/png;base64," + exportBase64()); }
    catch { setNotice(outputText.invalid); }
    finally { endOperation(); }
  };
  const onSave = async () => {
    const image = baseImg.current;
    if (!image || !beginOperation("save")) return;
    try {
      const png = exportBase64();
      const { format, quality } = await readCapturePreferences();
      if (image !== baseImg.current) return;
      await ipc.saveEditedImage(png, format, quality, session);
      if (image === baseImg.current) setNotice(t("Saved to gallery"));
    } catch (e) {
      if (image === baseImg.current) setNotice(`${t("Could not save screenshot:")} ${String(e)}`);
      console.error(e);
    } finally {
      endOperation();
    }
  };
  const onSaveAs = async () => {
    const image = baseImg.current;
    if (!image || !beginOperation("export")) return;
    try {
      const png = exportBase64();
      const { format, quality } = await readCapturePreferences();
      if (image !== baseImg.current) return;
      // The native backend owns the file picker; the webview never supplies a path.
      const saved = await ipc.saveImageAs(png, format, quality, session);
      if (saved && image === baseImg.current) setNotice(t("Image exported successfully."));
    } catch (e) {
      if (image === baseImg.current) setNotice(`${t("Could not export screenshot:")} ${String(e)}`);
      console.error(e);
    } finally {
      endOperation();
    }
  };
  const onCopy = async () => {
    const image = baseImg.current;
    if (!image || !beginOperation("copy")) return;
    try {
      await ipc.copyBase64ToClipboard(exportBase64(), session);
      if (image === baseImg.current) setNotice(t("Image copied to clipboard."));
    } catch (e) {
      if (image === baseImg.current) setNotice(`${t("Could not copy image:")} ${String(e)}`);
      console.error(e);
    } finally {
      endOperation();
    }
  };

  // Explicit workspace exit saves a recovery snapshot before revoking native
  // access. Existing explicit project slots and the original are untouched.
  const closeWorkspace = async () => {
    if (!onClose || operationLock.current || drawing.current || drag.current || pendingText) return;
    operationLock.current = true;
    setOperation("project");
    const image = baseImg.current;
    try {
      // If the source is still decoding, no edit can exist. Do not cancel
      // an explicit close merely because image.onload runs while queued.
      const needsRecovery = history.past.length > 0 || history.future.length > 0 || annotations.length > 0;
      if (needsRecovery && !image) throw new Error("Edited source unavailable");
      await queueProjectIO(() => !needsRecovery || image === baseImg.current, async () => {
        if (image && needsRecovery) {
          const source = await sourceFingerprint(image, pathB64);
          if (image !== baseImg.current) return;
          const raw = writeProjectHistory(history, source, image.naturalWidth, image.naturalHeight);
          await ipc.storeEditorProject(source, true, raw, session);
        }
        await ipc.closeEditorSession(session);
        onClose(session);
      });
    } catch {
      setRecoveryNotice(recoveryFailed);
      setNotice(recoveryFailed);
    } finally { endOperation(); }
  };

  // tipkovnica
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Tipkovnica dijaloga pripada unosu teksta, ne alatima editora.
      if (pendingText || e.defaultPrevented || (e.target instanceof HTMLElement &&
        e.target.closest("input, textarea, select, [contenteditable=true]"))) return;
      const key = e.key.toLowerCase();
      if (e.ctrlKey && (key === "y" || (e.shiftKey && key === "z"))) (e.preventDefault(), doRedo());
      else if (e.ctrlKey && key === "z") (e.preventDefault(), undo());
      else if (e.ctrlKey && key === "s") (e.preventDefault(), void onSave());
      else if (e.ctrlKey && key === "c") (e.preventDefault(), void onCopy());
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const content = (
      <div className="flex min-h-0 flex-1 flex-col text-text" aria-label={t("Image editor")}>
      {notice && <BrandNotice className="snapvere-editor-notice">{notice}</BrandNotice>}
      {/* kontekstni bar */}
      <div className="snapvere-editor-toolbar flex flex-wrap items-center gap-3 px-3 py-2" inert={pendingText !== null}>
        {onClose && <button type="button" className="snapvere-home-nav-button" autoFocus
          aria-label={t("Close")} title={t("Close")} disabled={operation !== null || pendingText !== null}
          onClick={() => void closeWorkspace()}>{t("Close")}</button>}
        <div className="snapvere-editor-heading" aria-label={t("Image editor")}>
          <span className="snapvere-section-eyebrow">{t("Image editor").toLocaleUpperCase()}</span>
          <strong>{t("Refine your capture")}</strong>
        </div>
        <div className="mx-1 h-5 w-px bg-border" aria-hidden="true" />
        {/* boje */}
        <div role="group" aria-label={t("Annotation colors")} className="flex items-center gap-1">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              aria-label={`${t("Annotation color")} ${c}`}
              aria-pressed={color === c}
              className={`h-6 w-6 rounded-full border-2 transition-transform ${color === c ? "scale-110 border-text" : "border-transparent"}`}
              style={{ background: c }}
              title={c}
            />
          ))}
          <input type="color" aria-label={t("Color")} title={t("Custom")} value={color}
            onChange={event => setColor(event.target.value)} className="h-6 w-7 rounded border border-border bg-bg" />
        </div>
        <div className="mx-1 h-5 w-px bg-border" />
        {/* stroke */}
        <label className="flex items-center gap-2 text-xs text-muted">
          {t("Thickness")}
          <input type="range" min={2} max={28} value={size} onChange={(e) => setSize(+e.target.value)} />
          <span className="w-6 font-mono">{size}</span>
        </label>
        <div className="ml-auto flex items-center gap-1">
          <IconBtn title={`${t("Undo")} (Ctrl+Z)`} onClick={undo} disabled={!history.past.length || operation !== null}>
            <Undo2 size={18} />
          </IconBtn>
          <IconBtn title={`${t("Redo")} (Ctrl+Y)`} onClick={doRedo} disabled={!history.future.length || operation !== null}>
            <Redo2 size={18} />
          </IconBtn>
          <div className="mx-1 h-5 w-px bg-border" />
          <button type="button" onClick={onCopy} disabled={!ready || operation !== null} aria-busy={operation === "copy"} className="snapvere-btn-secondary flex items-center gap-2 rounded-full px-3 py-1.5 text-sm hover:bg-elevated">
            {operation === "copy" ? <span className="snapvere-action-spinner" aria-hidden="true" /> : <Copy size={16} />} {t("Copy")}
          </button>
          <button type="button" onClick={onSaveAs} disabled={!ready || operation !== null} aria-busy={operation === "export"} aria-label={t("Save image as a new file")} className="snapvere-btn-secondary flex items-center gap-2 rounded-full px-3 py-1.5 text-sm hover:bg-elevated disabled:cursor-not-allowed disabled:opacity-40">
            {operation === "export" ? <span className="snapvere-action-spinner" aria-hidden="true" /> : <FileDown size={16} />} {t(operation === "export" ? "Exporting…" : "Save As")}
          </button>
          <button type="button" onClick={onSave} disabled={!ready || operation !== null} aria-busy={operation === "save"} className="snapvere-btn-primary flex items-center gap-2 rounded-full bg-accent px-3 py-1.5 text-sm text-white hover:opacity-90">
            {operation === "save" ? <span className="snapvere-action-spinner" aria-hidden="true" /> : <Save size={16} />} {t(operation === "save" ? "Saving…" : "Save")}
          </button>
        </div>
      </div>

      {pendingText && (
        <AnnotationTextDialog inline
          onCancel={() => setPendingText(null)}
          onApply={text => {
            commit({ ...pendingText, text });
            setPendingText(null);
          }}
        />
      )}
      <div className="flex min-h-0 flex-1" inert={pendingText !== null}>
        {/* paleta alata */}
        <div role="group" aria-label={t("Annotation tools")} className="snapvere-editor-tool-rail flex w-14 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-border bg-surface py-2">
          {TOOLS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTool(item.id)}
              disabled={operation !== null}
              title={item.id === "redact" ? redactLabel : item.id === "blur" ? pixelationLabel : item.id === "softBlur" ? blurLabel : t(item.label)}
              aria-label={item.id === "redact" ? redactLabel : item.id === "blur" ? pixelationLabel : item.id === "softBlur" ? blurLabel : t(item.label)}
              aria-pressed={tool === item.id}
              className={`snapvere-editor-tool flex h-10 w-10 shrink-0 items-center justify-center rounded-lg transition-colors ${
                tool === item.id ? "bg-accent text-white" : "text-muted hover:bg-elevated hover:text-text"
              }`}
            >
              <item.icon size={20} />
            </button>
          ))}
        </div>

        {/* canvas */}
        <div className={`snapvere-editor-stage flex min-h-0 flex-1 overflow-auto bg-bg p-6 ${zoom ? "items-start justify-start" : "items-center justify-center"}`}>
          {!ready && <div className="text-muted">{t("Loading image…")}</div>}
          <canvas
            ref={canvasRef}
            onMouseDown={onDown}
            onMouseMove={onMove}
            onMouseUp={onUp}
            onMouseLeave={onUp}
            className="rounded shadow-card"
            style={{ cursor: tool === "select" ? "default" : "crosshair", display: ready ? "block" : "none",
              maxWidth: zoom ? "none" : "100%", maxHeight: zoom ? "none" : "100%",
              flexShrink: zoom ? 0 : 1, width: zoom && baseImg.current ? baseImg.current.naturalWidth * zoom / 100 : undefined,
              height: zoom && baseImg.current ? baseImg.current.naturalHeight * zoom / 100 : undefined }}
          />
        </div>
        <aside aria-label={layersLabel} className="flex w-52 shrink-0 flex-col gap-2 overflow-auto border-l border-border bg-surface p-3">
          <div className="flex items-center justify-between gap-2">
            <strong className="text-sm">{layersLabel}</strong>
            <select aria-label={t("Zoom in")} value={zoom} onChange={event => setZoom(Number(event.target.value))}
              className="rounded border border-border bg-bg p-1 text-xs">
              <option value={0}>{t("Fit")}</option>
              {[25,50,100,200,400,800].map(value => <option key={value} value={value}>{value}%</option>)}
            </select>
          </div>
          <div className="grid gap-1">
            <button type="button" className="snapvere-btn-secondary text-xs" disabled={!ready || operation !== null}
              onClick={() => void handleProject("save")}>{saveProjectLabel}</button>
            <button type="button" className="snapvere-btn-secondary text-xs" disabled={!ready || operation !== null}
              onClick={() => void handleProject("open")}>{openProjectLabel}</button>
            <button type="button" className="snapvere-btn-secondary text-xs" disabled={!ready || operation !== null}
              onClick={() => void handleProject("recover")}>{recoverLabel}</button>
            <button type="button" className="snapvere-btn-secondary text-xs" disabled={!ready || operation !== null}
              onClick={() => void handleProject("previous")}>{PREVIOUS_PROJECT_COPY[language]}</button>
            <details className="rounded border border-border p-2 text-xs">
              <summary className="cursor-pointer">{exportProjectLabel} / {importProjectLabel}</summary>
              <p className="my-2 text-muted">{portableWarning}</p>
              <div className="grid gap-1">
                <button type="button" className="snapvere-btn-secondary" disabled={!ready || operation !== null}
                  onClick={() => void handleProject("export")}>{exportProjectLabel}</button>
                <button type="button" className="snapvere-btn-secondary" disabled={!ready || operation !== null}
                  onClick={() => void handleProject("import")}>{importProjectLabel}</button>
              </div>
            </details>
            <label className="flex items-start gap-1 text-xs">
              <input type="checkbox" checked={autosave} disabled={!ready || operation !== null}
                onChange={event => setAutosave(event.target.checked)} />{autosaveLabel}
            </label>
            {recoveryNotice && <p role="status" className="text-xs text-muted">{recoveryNotice}</p>}
          </div>
          <details className="rounded-lg border border-border p-2 text-xs">
            <summary className="cursor-pointer font-semibold">{outputText.title}</summary>
            <p className="mt-2 text-muted">{outputText.hint}</p>
            <p className="mt-1 text-muted">{outputText.blank}</p>
            <fieldset disabled={!ready || operation !== null} className="mt-2 grid gap-2">
              <legend>{outputText.crop}</legend>
              <div className="grid grid-cols-2 gap-1">
                {(["x","y","width","height"] as const).map(key => (
                  <label key={key} className="flex min-w-0 flex-col">{key === "width" ? "W" : key === "height" ? "H" : key.toUpperCase()} (px)
                    <input type="number" step={1} min={0} value={transform[key]}
                      onChange={event => setTransform(previous => ({...previous,[key]:event.target.value}))}
                      className="min-w-0 rounded border border-border bg-bg p-1" />
                  </label>
                ))}
              </div>
              <label>{outputText.rotation}
                <select aria-label={outputText.rotation} value={transform.rotation} onChange={event => setTransform(previous => ({...previous,rotation:Number(event.target.value)}))}
                  className="block w-full rounded border border-border bg-bg p-1">
                  {[0,90,180,270].map(value => <option key={value} value={value}>{value}°</option>)}
                </select>
              </label>
              <label><input type="checkbox" checked={transform.flipX} onChange={event => setTransform(previous => ({...previous,flipX:event.target.checked}))} /> {outputText.flipX}</label>
              <label><input type="checkbox" checked={transform.flipY} onChange={event => setTransform(previous => ({...previous,flipY:event.target.checked}))} /> {outputText.flipY}</label>
              <fieldset className="grid grid-cols-2 gap-1">
                <legend>{outputText.resize}</legend>
                {(["outputWidth","outputHeight"] as const).map(key => (
                  <label key={key} className="flex min-w-0 flex-col">{key === "outputWidth" ? "W" : "H"} (px)
                    <input type="number" step={1} min={1} value={transform[key]} placeholder={output ? String(output[key]) : ""}
                      onChange={event => setTransform(previous => ({...previous,[key]:event.target.value}))}
                      className="min-w-0 rounded border border-border bg-bg p-1" />
                  </label>
                ))}
              </fieldset>
              <fieldset className="grid gap-1">
                <legend>{socialText.title}</legend>
                <p className="text-muted">{socialText.hint}</p>
                {SOCIAL_IMAGE_PRESETS.map(preset => {
                  const draft = ready && baseImg.current ? socialImageTransform(preset.id, baseImg.current.naturalWidth, baseImg.current.naturalHeight) : null;
                  return <button key={preset.id} type="button" className="snapvere-btn-secondary rounded p-2 text-start"
                    disabled={!draft || operation !== null} onClick={() => { if (draft) setTransform(previous => previous.effect ? {...draft,effect:previous.effect} : draft); }}>
                    {preset.label} · {preset.width} × {preset.height}
                  </button>;
                })}
              </fieldset>
              <label>{effectText.title}
                <select aria-label={effectText.title} value={transform.effect ?? "original"}
                  className="block w-full rounded border border-border bg-bg p-1"
                  onChange={event => {
                    const value=event.target.value;
                    setTransform(previous => {
                      if (isImageEffect(value)) return {...previous,effect:value};
                      if (value !== "original") return previous;
                      const next={...previous}; delete next.effect; return next;
                    });
                  }}>
                  {(["original","grayscale","sepia","contrast"] as const).map(value =>
                    <option key={value} value={value}>{effectText[value]}</option>)}
                </select>
              </label>
              <p role="status">{output ? `${output.outputWidth} × ${output.outputHeight} px` : outputText.invalid}</p>
              <button type="button" className="snapvere-btn-secondary" disabled={!output} onClick={previewOutput}>{outputText.preview}</button>
              <button type="button" className="snapvere-btn-secondary" onClick={() => setTransform(defaultTransform())}>{outputText.reset}</button>
            </fieldset>
            {outputPreview && <img className="mt-2 max-h-40 w-full object-contain" src={outputPreview} alt={outputText.preview} />}
          </details>
          {canAlignLayers(annotations,selected) && <div role="group" aria-label={alignmentCopy[0]} className="rounded border border-border p-2 text-xs">
            <p className="mb-1 text-muted">{alignmentCopy[0]}</p>
            <div className="grid grid-cols-2 gap-1">
              {(["left","centerX","right","top","centerY","bottom"] as LayerAlignment[]).map((mode,index) =>
                <button key={mode} type="button" disabled={operation !== null}
                  className="snapvere-btn-secondary p-1 text-xs"
                  onClick={()=> { if (!drawing.current && !drag.current && !pendingText) updateLayers(prev=>alignLayers(prev,selected,mode)); }}>
                  {alignmentCopy[index+1]}
                </button>)}
            </div>
          </div>}
          {[...annotations].reverse().map(layer => {
            const protectedMask = layer.tool === "redact";
            const label = protectedMask ? redactLabel : layer.tool === "blur" ? pixelationLabel : layer.tool === "softBlur" ? blurLabel : t(TOOLS.find(item => item.id === layer.tool)?.label ?? layer.tool);
            return <div key={layer.id} className={`rounded-lg border p-2 text-xs ${selected.has(layer.id) ? "border-accent" : "border-border"}`}>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={selected.has(layer.id)} onChange={event => {
                  const checked = event.target.checked;
                  setSelected(prev => { const next = new Set(prev); if (checked) next.add(layer.id); else next.delete(layer.id); return next; });
                }} />
                <span className="truncate">{label}</span>
              </label>
              {!protectedMask && <div className="mt-2 flex items-center gap-2">
                <label className="flex items-center gap-1">
                  <input type="checkbox" checked={!layer.hidden} disabled={operation !== null}
                    onChange={() => updateLayers(prev => prev.map(item => item.id === layer.id ? { ...item, hidden: !item.hidden } : item))} />
                  {visibleLabel}
                </label>
                <button type="button" title={upLabel} aria-label={upLabel} disabled={operation !== null}
                  onClick={() => updateLayers(prev => reorderLayer(prev, layer.id, 1))}>↑</button>
                <button type="button" title={downLabel} aria-label={downLabel} disabled={operation !== null}
                  onClick={() => updateLayers(prev => reorderLayer(prev, layer.id, -1))}>↓</button>
              </div>}
              {!protectedMask && layer.tool !== "blur" && layer.tool !== "softBlur" && <label className="mt-2 flex items-center gap-1">
                {opacityLabel}
                <select value={layer.opacity ?? 1} disabled={operation !== null} className="min-w-0 rounded bg-bg"
                  onChange={event => { const opacity = Number(event.target.value); updateLayers(prev => prev.map(item => item.id === layer.id ? { ...item, opacity } : item)); }}>
                  {[0.25,0.5,0.75,1].map(value => <option key={value} value={value}>{value * 100}%</option>)}
                </select>
              </label>}
            </div>;
          })}
        </aside>
      </div>
      </div>
  );
  return onClose ? content : <WindowFrame title={`Snapvere — ${t("Editor")}`}>{content}</WindowFrame>;
}

function IconBtn({
  children,
  title,
  onClick,
  disabled,
}: {
  children: React.ReactNode;
  title: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-muted hover:bg-elevated hover:text-text disabled:cursor-not-allowed disabled:opacity-40"
    >
      {children}
    </button>
  );
}
