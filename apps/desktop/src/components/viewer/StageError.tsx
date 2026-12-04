// Snapvere by Brendigo
import { AlertTriangle } from "lucide-react";
import BrandMark from "../BrandMark";
import { useLanguage } from "../../lib/LanguageProvider";

export default function StageError({
  video,
  detail,
  onOpenExternal,
  onRetry,
}: {
  video: boolean;
  /** Tehnički razlog (MediaError) — mali red za bug reportove. */
  detail?: string;
  onOpenExternal: () => void;
  onRetry?: () => void;
}) {
  const { t } = useLanguage();
  return (
    <div role="alert" className="grid h-full place-items-center p-8 text-center">
      <div className="max-w-sm">
        <div className="mx-auto mb-4 relative h-14 w-14">
          <BrandMark className="h-full w-full" />
          <span className="absolute -bottom-1 -right-1 rounded-full bg-black p-1 ring-1 ring-white/15">
            <AlertTriangle size={16} className="text-warn" aria-hidden="true" />
          </span>
        </div>
        <h2 className="mb-1 text-base font-semibold">
          {t(video ? "This video can’t be played here" : "This image can’t be shown")}
        </h2>
        {!video && <p className="mb-5 text-sm text-muted">{t("The file may have been moved, renamed or deleted.")}</p>}
        {detail && (
          <details className="-mt-3 mb-5 rounded-lg border border-white/15 px-3 py-2 text-left text-xs text-muted">
            <summary className="cursor-pointer">{t("Technical details")}</summary>
            <p className="mt-2 break-all font-mono text-[10px]">{detail}</p>
          </details>
        )}
        {onRetry && <button type="button" onClick={onRetry}
          className="mr-2 rounded-full px-4 py-2 text-sm ring-1 ring-white/15 transition hover:bg-white/10">
          {t("Retry")}
        </button>}
        <button
          onClick={onOpenExternal}
          className="rounded-full px-4 py-2 text-sm ring-1 ring-white/15 transition hover:bg-white/10 active:scale-95"
        >
          {t("Open in default app")}
        </button>
      </div>
    </div>
  );
}

