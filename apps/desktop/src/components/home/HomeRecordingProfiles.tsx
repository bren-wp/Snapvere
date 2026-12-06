// Snapvere by Brendigo
import { useEffect, useState } from "react";
import ProRecordingProfiles from "../ProRecordingProfiles";
import { ipc } from "../../lib/ipc";
import { useLanguage } from "../../lib/LanguageProvider";
import type { PlatformCapabilities } from "../../lib/types";

export default function HomeRecordingProfiles() {
  const { language, t } = useLanguage();
  const [platform, setPlatform] = useState<PlatformCapabilities | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void ipc.getPlatformCapabilities().then(value => {
      if (active) setPlatform(value);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, []);
  return <>
    {failed && <p role="alert">{t("Could not load settings:")}</p>}
    <ProRecordingProfiles ready={platform !== null} linux={platform?.os === "linux"} language={language} />
  </>;
}
