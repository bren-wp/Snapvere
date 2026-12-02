// Snapvere by Brendigo
import { X } from "lucide-react";
import BrandMark from "./BrandMark";
import { hasTranslationKey } from "../lib/i18n";
import { useLanguage } from "../lib/LanguageProvider";

export default function RecordingError({ detail, onDismiss }: {
  detail: string; onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const reason = detail.replace(/^Error:\s*/, "").trim();
  const translated = hasTranslationKey(reason) ? t(reason) : null;
  return <section role="alert" className="snapvere-record-error" onMouseDown={event => event.stopPropagation()}>
    <BrandMark className="h-6 w-6 shrink-0" />
    <div className="min-w-0 flex-1">
      <strong className="text-sm">{t("Recording failed. Open Diagnostics for details.")}</strong>
      {translated ? <p className="mt-1 text-xs">{translated}</p> : (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer">{t("Technical details")}</summary>
          <p className="mt-1 whitespace-pre-wrap">{detail.slice(0, 2000)}</p>
        </details>
      )}
    </div>
    <button type="button" className="snapvere-btn-secondary rounded-lg p-2" onClick={onDismiss} aria-label={t("Close")} title={t("Close")}><X size={16} /></button>
  </section>;
}
