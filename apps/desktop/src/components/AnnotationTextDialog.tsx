// Snapvere by Brendigo
import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../lib/LanguageProvider";
import BrandMark from "./BrandMark";

/** Dijalog zadržava izvorne koordinate oznake u editoru do potvrde. */
export default function AnnotationTextDialog({ onApply, onCancel, inline = false }: {
  onApply: (value: string) => void; onCancel: () => void; inline?: boolean;
}) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState("");
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    if (element && !element.open) element.showModal();
    input.current?.focus();
    return () => {
      if (element?.open) element.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  const form = (
      <form className={inline ? "flex min-w-0 flex-wrap items-end gap-3" : "mt-4"} onSubmit={event => {
        event.preventDefault();
        if (value.trim()) onApply(value.trim());
      }}>
        <div className={inline ? "min-w-0 flex-1" : undefined}>
          <label className="block text-sm" htmlFor="snapvere-annotation-value">{t("Text")}</label>
          <input ref={input} id="snapvere-annotation-value" type="text"
            className="snapvere-dialog-input" value={value}
            onChange={event => setValue(event.target.value)} maxLength={512}
            placeholder={t("Type…")} />
        </div>
        <div className={inline ? "flex flex-wrap gap-2" : "snapvere-dialog-footer"}>
          <button type="button" className="snapvere-btn-secondary" onClick={onCancel}>{t("Cancel")}</button>
          <button type="submit" className="snapvere-btn-primary text-white" disabled={!value.trim()}>{t("Add text")}</button>
        </div>
      </form>
  );
  if (inline) return (
    <section aria-labelledby="snapvere-annotation-title"
      className="shrink-0 border-b border-border bg-surface px-4 py-3"
      onKeyDown={event => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
      }}>
      <h2 id="snapvere-annotation-title" className="mb-2 text-sm font-semibold">{t("Add annotation text")}</h2>
      {form}
    </section>
  );
  return (
    <dialog ref={dialog} aria-labelledby="snapvere-annotation-title"
      className="snapvere-brand-dialog"
      onCancel={event => { event.preventDefault(); onCancel(); }}>
      <div className="snapvere-dialog-identity">
        <BrandMark className="snapvere-dialog-mark" /><span>SNAPVERE</span>
      </div>
      <h2 id="snapvere-annotation-title" className="text-lg font-semibold">{t("Add annotation text")}</h2>
      {form}
    </dialog>
  );
}
