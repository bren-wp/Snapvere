// Snapvere by Brendigo
import {openPath,openUrl} from "@tauri-apps/plugin-opener";
import UpdateNotice from "../../components/UpdateNotice";
import {ipc} from "../../lib/ipc";
import {useLanguage} from "../../lib/LanguageProvider";
import {APP_NAME} from "../../lib/edition";
import {version as appVersion} from "../../../package.json";
import {Section} from "./SettingsControls";

export default function AboutSettings({linuxGifOnly,setNotice,embedded=false}:{linuxGifOnly:boolean;setNotice:(message:string)=>void;embedded?:boolean}){
  const {t}=useLanguage();
  const website = (url: string, resource: "website" | "license" | "download") => embedded ? ipc.openSettingsResource(resource) : openUrl(url);
  return (<Section title={t("About")}>
            <p className="text-sm text-muted">{APP_NAME} · {t("Version")} {appVersion}</p>
            <p className="mt-2 text-sm text-muted">
              {t("Screen capture and recording by Brendigo.")}
            </p>
            <div className="mt-3 flex flex-wrap gap-3 text-sm">
              <span className="font-medium text-muted">{t("Developer")}: Brendigo</span>
              <button
                type="button"
                onClick={() => void website("https://snapvere.com/", "website").catch((error) => setNotice(String(error)))}
                className="font-medium text-accent underline-offset-4 hover:underline focus-visible:underline"
                aria-label={t("Open Snapvere website")}
              >
                {t("Official website")}: snapvere.com
              </button>
            </div>
            <div className="mt-4">
              {linuxGifOnly && <p className="mb-2 text-sm text-muted">
                {t("On Linux, silent GIF recording is available. MP4, audio and recorded cursor are not supported.")}
              </p>}
              <UpdateNotice mode="settings" onAction={(url) => {
                if (url) void website(url, "download").catch(() => setNotice(t("Could not open the page.")));
              }} />
            </div>
            <div className="mt-5 rounded-xl border border-border/60 bg-elevated/20 p-4">
              <div className="text-sm font-medium">{t("Commercial license agreement")}</div>
              <p className="mt-2 text-xs leading-relaxed text-muted">
                {t("Commercial use is permitted. Open-source licenses remain valid. No account or activation key is needed.")}
              </p>
              <button
                type="button"
                onClick={() => void website("https://snapvere.com/license/", "license").catch((error) => setNotice(`${t("Cannot open license:")} ${String(error)}`))}
                className="mt-3 rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-elevated focus-visible:ring-2 focus-visible:ring-accent"
              >
                {t("Read license terms")}
              </button>
            </div>
            <div className="mt-6 rounded-xl border border-border/60 p-4">
              <div className="mb-1 text-sm font-medium">{t("Diagnostics")}</div>
              <p className="mb-3 text-xs text-muted">
                {t("Check the log to investigate recording and application errors.")}
              </p>
              <button
                onClick={async () => {
                  try {
                    if (embedded) await ipc.openSettingsResource("log");
                    else {
                      const path = await ipc.logFilePath();
                      if (path) await openPath(path);
                    }
                  } catch (error) {
                    console.error("Cannot open diagnostics log", error);
                    setNotice(String(error));
                  }
                }}
                className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-elevated"
              >
                {t("Open log file")}
              </button>
            </div>
          </Section>);
}
