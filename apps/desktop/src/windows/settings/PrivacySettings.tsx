// Snapvere by Brendigo
import {ipc} from "../../lib/ipc";
import {useLanguage} from "../../lib/LanguageProvider";
import {Section} from "./SettingsControls";

export default function PrivacySettings({setNotice}:{setNotice:(message:string)=>void}){
  const {t}=useLanguage();
  return (<Section title={t("Privacy")}>
            <div className="rounded-2xl border border-accent/25 bg-accent/5 p-5">
              <h2 className="text-base font-semibold">{t("Your captures stay on your computer")}</h2>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {t("Screenshots, recordings, and settings stay on your device. No account or upload is required.")}
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button type="button" onClick={async () => {
                  try { await ipc.openCaptureFolder(); }
                  catch (error) { setNotice(`${t("Cannot open capture folder:")} ${String(error)}`); }
                }} className="rounded-xl border border-border bg-elevated px-4 py-2 text-sm font-medium hover:border-accent focus-visible:ring-2 focus-visible:ring-accent">
                  {t("Open capture folder")}
                </button>
                <button type="button" onClick={async () => {
                  try { await ipc.openDataFolder(); }
                  catch (error) { setNotice(`${t("Cannot open data folder:")} ${String(error)}`); }
                }} className="rounded-xl border border-border bg-elevated px-4 py-2 text-sm font-medium hover:border-accent focus-visible:ring-2 focus-visible:ring-accent">
                  {t("Open data folder")}
                </button>
              </div>
            </div>
            <p className="mt-4 text-xs leading-relaxed text-muted">
              {t("Review and delete captures in the gallery. Closing Snapvere does not delete files.")}
            </p>
          </Section>);
}
