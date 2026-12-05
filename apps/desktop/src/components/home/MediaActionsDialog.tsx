// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { Copy, FileText, FolderOpen, FolderInput, Pencil, Play, Share2, Trash2, Files } from "lucide-react";
import BrandMark from "../BrandMark";
import OfflineOcrPanel from "./OfflineOcrPanel";
import { ipc } from "../../lib/ipc";
import { useLanguage } from "../../lib/LanguageProvider";
import { mediaActionsCopy } from "../../lib/mediaActionsCopy";
import { formatMediaDate, formatMediaSize } from "../../lib/mediaFormatting";
import { advanceDuplicateProgress, type DuplicateProgress } from "../../lib/duplicateProgress";
import { userMediaTags } from "../../lib/galleryPaging";
import { shareCopy } from "../../lib/shareCapture";
import { isVideo, type DuplicateReport, type DuplicateScanCursor, type Screenshot } from "../../lib/types";

export default function MediaActionsDialog({ shot, nativeFileOperations, onClose, onOpen, onReveal, onCopyPath, onShare, onDelete, onChanged }: {
  shot: Screenshot; nativeFileOperations: boolean; onClose: () => void;
  onOpen: () => void; onReveal: () => void; onCopyPath: () => void;
  onShare: () => void; onDelete: () => void;
  onChanged: (shot: Screenshot, duplicate: boolean) => void;
}) {
  const { t, language } = useLanguage();
  const copy = mediaActionsCopy(language);
  const dialog = useRef<HTMLDialogElement>(null);
  const lock = useRef(false);
  const [panel, setPanel] = useState<"actions" | "rename" | "properties">("actions");
  const [name, setName] = useState(shot.name);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [digest, setDigest] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateReport | null>(null);
  const [duplicateProgress, setDuplicateProgress] = useState<DuplicateProgress | null>(null);
  const [similarity, setSimilarity] = useState(false);
  const stillImage = !isVideo(shot) && ["png", "jpg", "jpeg", "webp"].includes(shot.format);
  const filename = shot.filePath.split(/[\\\\/]/).pop() || shot.name;
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    if (!element) return;
    if (!element.open) element.showModal();
    return () => {
      if (element.open) element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  const run = async (operation: "rename" | "move" | "duplicate" | "verify" | "findDuplicates" | "findSimilar", cursor?: DuplicateScanCursor) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setFailed(false);
    try {
      if (operation === "verify") {
        setDigest(null);
        setDigest(await ipc.verifyGalleryMedia(shot.id));
      } else if (operation === "findDuplicates" || operation === "findSimilar") {
        if (!cursor) {
          setDuplicates(null);
          setDuplicateProgress(null);
        }
        setSimilarity(operation === "findSimilar");
        const report = operation === "findSimilar" ? await ipc.findSimilarMedia(shot.id, cursor)
          : await ipc.findExactMediaDuplicates(shot.id, cursor);
        const progress = advanceDuplicateProgress(cursor ? duplicateProgress : null, report);
        setDuplicateProgress(progress);
        setDuplicates(report);
      } else {
        const updated = operation === "rename" ? await ipc.renameGalleryMedia(shot.id, name)
          : operation === "move" ? await ipc.moveGalleryMedia(shot.id)
          : await ipc.duplicateGalleryMedia(shot.id);
        if (updated) onChanged(updated, operation === "duplicate");
      }
    } catch { setFailed(true); }
    finally { lock.current = false; setBusy(false); }
  };
  const changePanel = (next: typeof panel) => { setFailed(false); setPanel(next); };
  const rows = [
    [copy.filename, filename], [copy.format, shot.format.toUpperCase()],
    [copy.dimensions, `${shot.width} × ${shot.height}`],
    [copy.size, `${formatMediaSize(shot.sizeBytes, language)} (${shot.sizeBytes} B)`],
    [copy.created, formatMediaDate(shot.createdAt, language)], [copy.location, shot.filePath],
    [copy.tags, userMediaTags(shot.tags).join(", ") || "—"],
  ];
  return (
    <dialog ref={dialog} className="snapvere-brand-dialog snapvere-media-actions" aria-labelledby="snapvere-media-actions-title"
      onCancel={event => { event.preventDefault(); if (!lock.current) onClose(); }}>
      <div className="snapvere-dialog-identity"><BrandMark className="snapvere-dialog-mark" /><span>SNAPVERE</span></div>
      <h2 id="snapvere-media-actions-title" className="text-lg font-semibold">{copy[panel]}</h2>
      <p className="mb-4 truncate text-sm text-muted" title={filename}>{filename}</p>
      {panel === "actions" && <div className="snapvere-media-action-list">
        <button disabled={busy} onClick={onOpen}><Play size={16}/>{t(isVideo(shot) ? "Play recording" : "View screenshot")}</button>
        {nativeFileOperations && <>
          <button disabled={busy} onClick={() => changePanel("rename")}><Pencil size={16}/>{copy.rename}</button>
          <button disabled={busy} title={copy.sameVolume} onClick={() => void run("move")}><FolderInput size={16}/>{copy.move}</button>
        </>}
        <button disabled={busy} onClick={() => void run("duplicate")}><Files size={16}/>{copy.duplicate}</button>
        <button disabled={busy} onClick={() => changePanel("properties")}><FileText size={16}/>{copy.properties}</button>
        <button disabled={busy} onClick={onReveal}><FolderOpen size={16}/>{t("Show in folder")}</button>
        <button disabled={busy} onClick={onCopyPath}><Copy size={16}/>{t("Copy file path")}</button>
        <button disabled={busy} onClick={onShare}><Share2 size={16}/>{shareCopy(language).title}</button>
        <div className="my-1 border-t border-border"/>
        <button disabled={busy} onClick={onDelete}><Trash2 size={16} className="text-danger"/>{t("Delete")}</button>
      </div>}
      {panel === "rename" && <form onSubmit={event => { event.preventDefault(); void run("rename"); }}>
        <label htmlFor="snapvere-media-name" className="text-sm">{copy.filename}</label>
        <input id="snapvere-media-name" className="snapvere-dialog-input" value={name} maxLength={160} disabled={busy}
          onChange={event => setName(event.target.value)} />
        <p className="mt-2 text-xs text-muted">.{filename.split(".").pop()}</p>
        <div className="snapvere-dialog-footer">
          <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => changePanel("actions")}>{t("Cancel")}</button>
          <button type="submit" className="snapvere-btn-primary" disabled={busy || !name.trim()}>{copy.rename}</button>
        </div>
      </form>}
      {panel === "properties" && <>
        <dl className="snapvere-media-properties">
          {rows.map(([label, value]) => <div key={label} className="contents"><dt>{label}</dt><dd>{value}</dd></div>)}
          {digest && <><dt>{copy.checksum}</dt><dd className="font-mono">{digest}</dd></>}
        </dl>
        {duplicates && duplicateProgress && <section className="mt-3 space-y-2 text-sm" aria-live="polite">
          <p>{similarity ? copy.similar : copy.identical} ({copy.batch}): <strong>{duplicates.matches.length}</strong></p>
          {similarity && <p className="text-muted">{copy.similarityNote}</p>}
          <p>{similarity ? copy.similar : copy.identical}: <strong>{duplicateProgress.matches}</strong></p>
          <p className="text-muted">{copy.checked}: {duplicateProgress.checked} · {copy.unavailable}: {duplicateProgress.unavailable}</p>
          <p className="text-muted">{duplicateProgress.checked + duplicateProgress.unavailable}/{duplicateProgress.candidates}</p>
          {(duplicates.next || duplicateProgress.unavailable > 0) && <p className="text-muted">{copy.incomplete}</p>}
          {duplicates.next && <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => void run(similarity ? "findSimilar" : "findDuplicates", duplicates.next ?? undefined)}>{copy.nextBatch}</button>}
          {duplicates.matches.length > 0 && <ul className="max-h-36 overflow-y-auto rounded-lg border border-border p-2">
            {duplicates.matches.map(match => <li key={match.id} className="truncate" title={match.name}>{match.name}</li>)}
          </ul>}
        </section>}
        {!isVideo(shot) && <OfflineOcrPanel key={shot.id} shot={shot} disabled={busy} onBusy={value => { lock.current=value; setBusy(value); }} />}
        <div className="snapvere-dialog-footer">
          <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => void run("findDuplicates")}>{copy.findDuplicates}</button>
          {stillImage && <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => void run("findSimilar")}>{copy.findSimilar}</button>}
          <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => void run("verify")}>{copy.verify}</button>
          <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={() => changePanel("actions")}>{copy.actions}</button>
        </div>
      </>}
      {busy && <p role="status" className="mt-3 text-sm text-muted">{t("Loading…")}</p>}
      {failed && <p role="alert" className="mt-3 text-sm text-danger">{copy.failed}</p>}
      {panel === "actions" && nativeFileOperations && <p className="mt-3 text-xs text-muted">{copy.sameVolume}</p>}
      <div className="snapvere-dialog-footer">
        <button type="button" disabled={busy} className="snapvere-btn-secondary" onClick={onClose}>{t("Cancel")}</button>
      </div>
    </dialog>
  );
}
