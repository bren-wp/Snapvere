// Snapvere by Brendigo
import { X } from "lucide-react";
import BrandMark from "./BrandMark";
import { useLanguage } from "../lib/LanguageProvider";

export default function RecordingError({ detail, onDismiss }: {
  detail: string; onDismiss: () => void;
}) {
  const { t } = useLanguage();
  return <section role="alert" className="snapvere-record-error" onMouseDown={event => event.stopPropagation()}>
    <BrandMark className="h-6 w-6 shrink-0" />
    <div className="min-w-0 flex-1">
      <strong className="text-sm">{t("Recording failed. Open Diagnostics for details.")}</strong>
      <p className="mt-1 whitespace-pre-wrap text-xs">{detail.slice(0, 2000)}</p>
    </div>
    <button type="button" className="snapvere-btn-secondary rounded-lg p-2" onClick={onDismiss} aria-label={t("Close")} title={t("Close")}><X size={16} /></button>
  </section>;
}
