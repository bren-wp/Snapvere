// Snapvere by Brendigo
import BrandNotice from "./BrandNotice";
import { useCallback, useEffect, useRef, useState } from "react";
import { BellRing } from "lucide-react";
import { ipc } from "../lib/ipc";
import type { Language } from "../lib/i18n";
import { useLanguage } from "../lib/LanguageProvider";
import { autoUpdateChecksEnabled, updateTarget, downloadUpdatePackage, checkForUpdates, shouldShowReleaseNotice, type AvailableUpdate } from "../lib/updateFeed";
import { version as installedVersion } from "../../package.json";

type TextSet = Readonly<{
  available: string; check: string; checking: string; upToDate: string;
  unreachable: string; download: string; settings: string; close: string; automatic: string; disabled: string;
}>;
const en: TextSet = {
  available: "New Snapvere version available", check: "Check for updates",
  checking: "Checking for updates…", upToDate: "You have the latest version.",
  unreachable: "No compatible update is available, or the update server is unavailable.",
  download: "Download update", settings: "View update in Settings", close: "Dismiss",
  automatic: "Check automatically on startup",
  disabled: "Automatic checks are off. Use Check for updates to check manually.",
};
const words: Partial<Record<Language, TextSet>> = {
  hr: { available: "Dostupna je nova verzija Snapverea", check: "Provjeri ažuriranja",
    checking: "Provjeravam ažuriranja…", upToDate: "Imate najnoviju verziju.",
    unreachable: "Nema kompatibilnog ažuriranja ili poslužitelj nije dostupan.",
    download: "Preuzmi ažuriranje", settings: "Pogledaj ažuriranje u postavkama", close: "Zatvori", automatic: "Provjeri automatski pri pokretanju", disabled: "Automatska provjera je isključena. Ažuriranja možete provjeriti ručno." },
  de: { available: "Neue Snapvere-Version verfügbar", check: "Auf Updates prüfen",
    checking: "Suche nach Updates…", upToDate: "Sie haben die neueste Version.",
    unreachable: "Kein kompatibles Update verfügbar oder Update-Server nicht erreichbar.",
    download: "Update herunterladen", settings: "Update in Einstellungen ansehen", close: "Schließen", automatic: "Beim Start automatisch prüfen", disabled: "Automatische Updatesuche ist aus. Nutzen Sie die manuelle Prüfung." },
  es: { available: "Nueva versión de Snapvere disponible", check: "Buscar actualizaciones",
    checking: "Buscando actualizaciones…", upToDate: "Tienes la última versión.",
    unreachable: "No hay una actualización compatible o el servidor no está disponible.",
    download: "Descargar actualización", settings: "Ver actualización en Ajustes", close: "Cerrar", automatic: "Comprobar automáticamente al iniciar", disabled: "La búsqueda automática está desactivada. Puede comprobar manualmente." },
  fr: { available: "Nouvelle version de Snapvere disponible", check: "Rechercher des mises à jour",
    checking: "Recherche de mises à jour…", upToDate: "Vous avez la dernière version.",
    unreachable: "Aucune mise à jour compatible ou serveur indisponible.",
    download: "Télécharger la mise à jour", settings: "Voir la mise à jour dans Paramètres", close: "Fermer", automatic: "Vérifier automatiquement au démarrage", disabled: "La vérification automatique est désactivée. Vérifiez manuellement." },
  it: { available: "Nuova versione di Snapvere disponibile", check: "Controlla aggiornamenti",
    checking: "Ricerca aggiornamenti…", upToDate: "Hai l'ultima versione.",
    unreachable: "Nessun aggiornamento compatibile o server non disponibile.",
    download: "Scarica aggiornamento", settings: "Visualizza aggiornamento in Impostazioni", close: "Chiudi", automatic: "Controlla automaticamente all'avvio", disabled: "La verifica automatica è disattivata. Controlla manualmente." },
  pt: { available: "Nova versão do Snapvere disponível", check: "Procurar atualizações",
    checking: "A procurar atualizações…", upToDate: "Tem a versão mais recente.",
    unreachable: "Não há atualização compatível ou o servidor está indisponível.",
    download: "Descarregar atualização", settings: "Ver atualização nas Definições", close: "Fechar", automatic: "Verificar automaticamente ao iniciar", disabled: "A verificação automática está desativada. Verifique manualmente." },
  nl: { available: "Nieuwe Snapvere-versie beschikbaar", check: "Controleren op updates",
    checking: "Updates controleren…", upToDate: "Je hebt de nieuwste versie.",
    unreachable: "Geen compatibele update beschikbaar of updateserver niet bereikbaar.",
    download: "Update downloaden", settings: "Update in Instellingen bekijken", close: "Sluiten", automatic: "Automatisch controleren bij starten", disabled: "Automatisch controleren staat uit. Controleer handmatig." },
  pl: { available: "Dostępna jest nowa wersja Snapvere", check: "Sprawdź aktualizacje",
    checking: "Sprawdzanie aktualizacji…", upToDate: "Masz najnowszą wersję.",
    unreachable: "Brak zgodnej aktualizacji lub serwer jest niedostępny.",
    download: "Pobierz aktualizację", settings: "Pokaż aktualizację w Ustawieniach", close: "Zamknij", automatic: "Sprawdzaj automatycznie przy uruchomieniu", disabled: "Automatyczne sprawdzanie jest wyłączone. Sprawdź ręcznie." },
  cs: { available: "Je dostupná nová verze Snapvere", check: "Zkontrolovat aktualizace",
    checking: "Kontrola aktualizací…", upToDate: "Máte nejnovější verzi.",
    unreachable: "Není dostupná kompatibilní aktualizace nebo server.",
    download: "Stáhnout aktualizaci", settings: "Zobrazit aktualizaci v Nastavení", close: "Zavřít", automatic: "Automaticky kontrolovat při spuštění", disabled: "Automatická kontrola je vypnutá. Zkontrolujte ručně." },
  sk: { available: "Je dostupná nová verzia Snapvere", check: "Skontrolovať aktualizácie",
    checking: "Kontrola aktualizácií…", upToDate: "Máte najnovšiu verziu.",
    unreachable: "Kompatibilná aktualizácia alebo server nie sú dostupné.",
    download: "Stiahnuť aktualizáciu", settings: "Zobraziť aktualizáciu v Nastaveniach", close: "Zavrieť", automatic: "Automaticky kontrolovať pri spustení", disabled: "Automatická kontrola je vypnutá. Skontrolujte ručne." },
  sl: { available: "Na voljo je nova različica Snapvere", check: "Preveri posodobitve",
    checking: "Preverjanje posodobitev…", upToDate: "Imate najnovejšo različico.",
    unreachable: "Združljiva posodobitev ali strežnik nista na voljo.",
    download: "Prenesi posodobitev", settings: "Poglej posodobitev v nastavitvah", close: "Zapri", automatic: "Samodejno preveri ob zagonu", disabled: "Samodejno preverjanje je izklopljeno. Preverite ročno." },
};

const unavailableCopy:Record<string,readonly [string,string]>={
  "en": [
    "Automatic installation is not available for this distribution.",
    "Official downloads"
  ],
  "hr": [
    "Automatska instalacija nije dostupna za ovu distribuciju.",
    "Službena preuzimanja"
  ],
  "de": [
    "Für diese Distribution ist keine automatische Installation verfügbar.",
    "Offizielle Downloads"
  ],
  "es": [
    "La instalación automática no está disponible para esta distribución.",
    "Descargas oficiales"
  ],
  "fr": [
    "L’installation automatique n’est pas disponible pour cette distribution.",
    "Téléchargements officiels"
  ],
  "it": [
    "L’installazione automatica non è disponibile per questa distribuzione.",
    "Download ufficiali"
  ],
  "pt": [
    "A instalação automática não está disponível para esta distribuição.",
    "Transferências oficiais"
  ],
  "nl": [
    "Automatische installatie is niet beschikbaar voor deze distributie.",
    "Officiële downloads"
  ],
  "pl": [
    "Automatyczna instalacja nie jest dostępna dla tej dystrybucji.",
    "Oficjalne pliki"
  ],
  "cs": [
    "Automatická instalace není pro tuto distribuci dostupná.",
    "Oficiální stažení"
  ],
  "sk": [
    "Automatická inštalácia nie je pre túto distribúciu dostupná.",
    "Oficiálne stiahnutia"
  ],
  "sl": [
    "Samodejna namestitev za to distribucijo ni na voljo.",
    "Uradni prenosi"
  ]
};

const downloadCopy:Record<string,readonly [string,string,string,string]>={
  "en": [
    "Saving verified update…",
    "Package saved. Installation has not been started.",
    "Download failed or cancelled. No installation was started.",
    "Cancel download"
  ],
  "hr": [
    "Spremanje provjerenog ažuriranja…",
    "Paket je spremljen. Instalacija nije pokrenuta.",
    "Preuzimanje nije uspjelo ili je prekinuto. Instalacija nije pokrenuta.",
    "Prekini preuzimanje"
  ],
  "de": [
    "Verifiziertes Update speichern…",
    "Paket gespeichert. Installation nicht gestartet.",
    "Download fehlgeschlagen oder abgebrochen. Keine Installation gestartet.",
    "Download abbrechen"
  ],
  "es": [
    "Guardando actualización verificada…",
    "Paquete guardado. No se inició la instalación.",
    "Descarga fallida o cancelada. No se inició la instalación.",
    "Cancelar descarga"
  ],
  "fr": [
    "Enregistrement de la mise à jour vérifiée…",
    "Paquet enregistré. Installation non lancée.",
    "Téléchargement échoué ou annulé. Installation non lancée.",
    "Annuler le téléchargement"
  ],
  "it": [
    "Salvataggio aggiornamento verificato…",
    "Pacchetto salvato. Installazione non avviata.",
    "Download non riuscito o annullato. Installazione non avviata.",
    "Annulla download"
  ],
  "pt": [
    "A guardar atualização verificada…",
    "Pacote guardado. Instalação não iniciada.",
    "Transferência falhou ou foi cancelada. Instalação não iniciada.",
    "Cancelar transferência"
  ],
  "nl": [
    "Geverifieerde update opslaan…",
    "Pakket opgeslagen. Installatie niet gestart.",
    "Download mislukt of geannuleerd. Installatie niet gestart.",
    "Download annuleren"
  ],
  "pl": [
    "Zapisywanie zweryfikowanej aktualizacji…",
    "Pakiet zapisany. Instalacja nie została uruchomiona.",
    "Pobieranie nieudane lub anulowane. Instalacja nie została uruchomiona.",
    "Anuluj pobieranie"
  ],
  "cs": [
    "Ukládání ověřené aktualizace…",
    "Balíček uložen. Instalace nebyla spuštěna.",
    "Stažení selhalo nebo bylo zrušeno. Instalace nebyla spuštěna.",
    "Zrušit stažení"
  ],
  "sk": [
    "Ukladanie overenej aktualizácie…",
    "Balík uložený. Inštalácia nebola spustená.",
    "Sťahovanie zlyhalo alebo bolo zrušené. Inštalácia nebola spustená.",
    "Zrušiť sťahovanie"
  ],
  "sl": [
    "Shranjevanje preverjene posodobitve…",
    "Paket shranjen. Namestitev ni bila zagnana.",
    "Prenos ni uspel ali je bil preklican. Namestitev ni bila zagnana.",
    "Prekliči prenos"
  ]
};

const installCopy:Record<Language,readonly [string,string,string]> = {
  en:["Install update","Verified update ready to install.","Starting update…"],
  hr:["Instaliraj ažuriranje","Provjereno ažuriranje spremno je za instalaciju.","Pokretanje ažuriranja…"],
  de:["Update installieren","Verifiziertes Update bereit.","Update wird gestartet…"],
  es:["Instalar actualización","Actualización verificada lista.","Iniciando actualización…"],
  fr:["Installer la mise à jour","Mise à jour vérifiée prête.","Démarrage de la mise à jour…"],
  it:["Installa aggiornamento","Aggiornamento verificato pronto.","Avvio aggiornamento…"],
  pt:["Instalar atualização","Atualização verificada pronta.","A iniciar atualização…"],
  nl:["Update installeren","Geverifieerde update gereed.","Update starten…"],
  pl:["Zainstaluj aktualizację","Zweryfikowana aktualizacja jest gotowa.","Uruchamianie aktualizacji…"],
  cs:["Nainstalovat aktualizaci","Ověřená aktualizace je připravena.","Spouštění aktualizace…"],
  sk:["Nainštalovať aktualizáciu","Overená aktualizácia je pripravená.","Spúšťanie aktualizácie…"],
  sl:["Namesti posodobitev","Preverjena posodobitev je pripravljena.","Zagon posodobitve…"],
};
const AUTO_KEY = "snapvere-auto-update-check";
const DISMISS_KEY = "snapvere-dismissed-update-version";

export default function UpdateNotice({
  mode, onAction, raised = false,
}: {
  mode: "home" | "settings";
  onAction?: () => void | Promise<void>;
  /** Raise the corner notice above a transient Home action toast. */
  raised?: boolean;
}) {
  const { language } = useLanguage();
  const w = words[language] ?? en;
  const [noPackage]=unavailableCopy[language]??unavailableCopy.en;
  const [saving,,failed,cancelDownload]=downloadCopy[language]??downloadCopy.en;
  const [installLabel,readyLabel,installingLabel]=installCopy[language]??installCopy.en;
  const downloadController=useRef<AbortController|null>(null);
  const readyToken=useRef<string|null>(null);
  const installing=useRef(false);
  const [downloadState,setDownloadState]=useState<"idle"|"saving"|"ready"|"installing"|"failed">("idle");
  const [downloadProgress,setDownloadProgress]=useState(0);
  useEffect(()=>()=>{ downloadController.current?.abort(); if(readyToken.current&&!installing.current)void ipc.abortUpdateDownload(readyToken.current).catch(()=>{}); },[]);
  const [available, setAvailable] = useState<AvailableUpdate | null>(null);
  const [state, setState] = useState<"idle" | "checking" | "current" | "error">("idle");
  const [selectedPackage, setSelectedPackage] = useState("");
  // Closing one release should not reopen its banner on every window focus
  // or hourly fetch; a newly published version is shown again.
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(() => {
    try { return localStorage.getItem(DISMISS_KEY); }
    catch { return null; }
  });
  const [autoEnabled, setAutoEnabled] = useState(() => {
    try { return autoUpdateChecksEnabled(localStorage.getItem(AUTO_KEY)); }
    catch { return false; }
  });
  const [platformOs, setPlatformOs] = useState<string | null>(null);
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    let mounted = true;
    // Fail closed until the trusted native platform has been identified.
    void ipc.getPlatformCapabilities().then((caps) => {
      if (mounted) {
        setPlatformOs(caps.os);
        setInstalled(caps.installedUpdateEligible === true);
      }
    }).catch((error) => {
      // A missing native bridge must not initiate networking or leak diagnostic details.
      void error;
    });
    return () => { mounted = false; };
  }, []);
  const controller = useRef<AbortController | null>(null);
  const lastAttemptAt = useRef(0);

  const check = useCallback(async () => {
    if (!updateTarget(platformOs, true)) {
      controller.current?.abort();
      setAvailable(null);
      setState("idle");
      return;
    }
    if(downloadController.current||readyToken.current)return;
    lastAttemptAt.current = Date.now();
    controller.current?.abort();
    const active = new AbortController();
    controller.current = active;
    setState("checking");
    try {
      const target = updateTarget(platformOs, true);
      if (!target) return;
      const linuxVersion = target.os === "linux" ? await ipc.checkLinuxFullUpdate() : null;
      const info = target.os === "linux"
        ? (linuxVersion ? {version: linuxVersion, notes: "", packages: []} : null)
        : await checkForUpdates(installedVersion, active.signal, target, installed);
      if (!active.signal.aborted) {
        const visible=info?{...info,packages:installed?info.packages?.filter(item=>item.kind==="installer"&&target.os==="windows")??[]:[]}:null;
        setAvailable(visible);
        setSelectedPackage(visible?.packages?.[0]?.name ?? "");
        setState("current");
      }
    } catch (error) {
      if (!active.signal.aborted) {
        // Network errors must never interrupt capture, recording or Settings.
        // Network failures are displayed locally without forwarding logs.
        void error;
        setAvailable(null);
        setState("error");
      }
    }
  }, [platformOs, installed]);
  useEffect(() => {
    if (!updateTarget(platformOs, true)) {
      controller.current?.abort();
      setAvailable(null);
      setState("idle");
      return;
    }
    if (autoEnabled) void check();
    else setState("idle");
    // Check again while the app stays open. A minimized-to-tray window checks
    // when it regains focus, avoiding polling a hidden capture application.
    const onFocus = () => {
      // WebView2's distinct Settings/Home windows may share localStorage but
      // need not deliver a cross-window storage event consistently. Reconcile
      // both saved preferences before scheduling another network request.
      let enabledOnDisk = autoEnabled;
      try {
        enabledOnDisk = autoUpdateChecksEnabled(localStorage.getItem(AUTO_KEY));
        setDismissedVersion(localStorage.getItem(DISMISS_KEY));
      } catch { /* Keep current in-memory preference if storage is blocked. */ }
      if (enabledOnDisk !== autoEnabled) {
        setAutoEnabled(enabledOnDisk);
        if (!enabledOnDisk) {
          controller.current?.abort();
          if (!downloadController.current && !readyToken.current && !installing.current) {
            setAvailable(null);
            setState("idle");
          }
        }
        // Enabling triggers one request through the effect, not two.
        return;
      }
      if (enabledOnDisk && Date.now() - lastAttemptAt.current >= 5 * 60_000) {
        void check();
      }
    };
    const interval = window.setInterval(() => {
      if (autoEnabled && document.visibilityState === "visible") void check();
    }, 60 * 60_000);
    window.addEventListener("focus", onFocus);
    return () => {
      controller.current?.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
    };
  }, [platformOs, installed, autoEnabled, check]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === AUTO_KEY) {
        setAutoEnabled(autoUpdateChecksEnabled(event.newValue));
        if (!autoUpdateChecksEnabled(event.newValue)) {
          controller.current?.abort();
          if (!downloadController.current && !readyToken.current && !installing.current) {
            setAvailable(null);
            setState("idle");
          }
        }
      }
      if (event.key === DISMISS_KEY) setDismissedVersion(event.newValue);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const dismiss = () => {
    if (!available) return;
    setDismissedVersion(available.version);
    try { localStorage.setItem(DISMISS_KEY, available.version); }
    catch { /* Dismiss still works for this session. */ }
  };

  const changeAuto = (enabled: boolean) => {
    setAutoEnabled(enabled);
    try { localStorage.setItem(AUTO_KEY, String(enabled)); }
    catch { /* A blocked store must not break Settings. */ }
    if (!enabled) {
      controller.current?.abort();
      if (!downloadController.current && !readyToken.current && !installing.current) {
        setAvailable(null);
        setState("idle");
      }
    }
  };

  async function download(){
    if(!available||!installed||downloadController.current||readyToken.current)return;
    const target=updateTarget(platformOs,true);
    const chosen=available.packages?.find(item=>item.name===selectedPackage);
    if(!target||!chosen||chosen.kind!=="installer"||target.os!=="windows")return;
    const active=new AbortController();downloadController.current=active;
    // Do not let a background check replace the explicitly selected release.
    controller.current?.abort();
    setDownloadProgress(0);setDownloadState("saving");
    const timeout=setTimeout(()=>active.abort(),30*60_000);
    let token:string|null=null;
    let keep=false;
    try{
      const latest=await checkForUpdates(installedVersion,active.signal,target,installed);
      const entry=latest?.packages?.find(item=>item.name===chosen.name);
      if(!latest||latest.version!==available.version||!entry||entry.kind!==chosen.kind||entry.fullRelease!==chosen.fullRelease||entry.from!==chosen.from||entry.sha256!==chosen.sha256||entry.size!==chosen.size)throw new Error("Update changed");
      const catalog=entry.fullRelease?latest.fullCatalog:latest.signedCatalog;
      if(!catalog)throw new Error("Update catalog unavailable");
      token=await ipc.beginUpdateDownload(catalog,latest.version,entry.name,entry.size,entry.sha256);
      if(token===null){setDownloadState("idle");return;}
      const session=token;
      await downloadUpdatePackage(latest.version,target,entry,installedVersion,active.signal,{
        write:(offset,block)=>ipc.writeUpdateDownload(session,offset,block),
        finish:()=>ipc.finishUpdateDownload(session),
        abort:()=>ipc.abortUpdateDownload(session),
      },(received,total)=>setDownloadProgress(received/total));
      active.signal.throwIfAborted();
      keep=true;
      readyToken.current=session;
      // The explicit Install update click authorizes download and native
      // handoff. Native consent and idle checks remain authoritative.
      await install();
    }catch{setDownloadState("failed");}
    finally{if(token&&!keep)await ipc.abortUpdateDownload(token).catch(()=>{});clearTimeout(timeout);downloadController.current=null;}
  }

  async function install(){
    const token=readyToken.current;
    if(!token||installing.current)return;
    installing.current=true;
    setDownloadState("installing");
    try{
      if(await ipc.installUpdate(token)){readyToken.current=null;}
      else setDownloadState("ready");
    }catch{
      readyToken.current=null;await ipc.abortUpdateDownload(token).catch(()=>{});
      setDownloadState("failed");
    }finally{installing.current=false;}
  }

  function cancelReady(){
    const token=readyToken.current;readyToken.current=null;
    if(token)void ipc.abortUpdateDownload(token).catch(()=>{});
    setDownloadState("idle");
  }

  // Only an explicitly supported native platform may use the release catalog.
  if (!updateTarget(platformOs, true)) return null;
  const updateBusy = downloadState === "saving" || downloadState === "installing";
  const canInstall = Boolean(selectedPackage);
  // Keep the initiating window alive as a progress/cancellation surface.
  if (mode === "home" && downloadState === "idle" && !shouldShowReleaseNotice(available, dismissedVersion)) return null;
  return (
    <section
      role="status"
      aria-live="polite"
      aria-label={available ? w.available : w.check}
      className={mode === "home"
        ? `fixed ${raised ? "bottom-20" : "bottom-4"} right-4 z-30 w-[min(380px,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-4 text-sm shadow-card ring-1 ring-white/10`
        : "rounded-xl border border-border bg-elevated/80 px-4 py-3 text-sm"}
    >
      {available ? (
        <div className="flex flex-wrap items-center gap-3">
          {mode === "home" && <BellRing size={20} className="shrink-0 text-accent" aria-hidden="true" />}
          <div className="min-w-0 flex-1">
            <strong className="text-text">{w.available}: {available.version}</strong>
            {available.notes && <p className="mt-1 line-clamp-2 text-xs text-muted">{available.notes}</p>}
          </div>
          {mode === "settings" && Boolean(available.packages?.length) && (
            <select disabled={downloadState==="saving"||downloadState==="ready"||downloadState==="installing"} aria-label={w.download} value={selectedPackage} onChange={event => setSelectedPackage(event.target.value)}
              className="max-w-full rounded-lg border border-border bg-elevated px-2 py-2 text-xs">
              {available.packages?.map(item => <option key={item.name} value={item.name}>{item.name} · {(item.size / 1048576).toFixed(1)} MiB</option>)}
            </select>
          )}
          {(mode==="home"||Boolean(selectedPackage))&&<button type="button" disabled={downloadState==="saving"||downloadState==="installing"} onClick={() => {
              if (downloadState === "ready") void install();
              else if (canInstall) void download();
              else if (mode === "home") void onAction?.();
            }}
            className="rounded-lg bg-accent px-3 py-2 font-semibold text-white focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">
            {downloadState === "installing" ? installingLabel : canInstall || downloadState === "ready" ? installLabel : w.settings}
          </button>}
          <button type="button" disabled={updateBusy || downloadState === "ready"} onClick={() => { setDownloadState("idle"); dismiss(); }}
            className="rounded-lg px-2 py-2 text-muted hover:text-text"
            aria-label={w.close}>{w.close}</button>
        </div>
      ) : mode === "settings" && (
        <p className="text-muted">{state === "checking" ? w.checking : state === "error" ? w.unreachable : state === "idle" ? w.disabled : w.upToDate}</p>
      )}
      {mode === "settings" && available&&!selectedPackage&&<p className="mt-2 text-xs text-muted">{noPackage}</p>}
      {downloadState!=="idle"&&<div className="mt-3 space-y-2"><BrandNotice severity={downloadState==="failed"?"error":"info"}>{downloadState==="saving"?saving:downloadState==="ready"?readyLabel:downloadState==="installing"?installingLabel:failed}</BrandNotice>{downloadState==="saving"&&<><progress aria-label={saving} className="w-full" max={1} value={downloadProgress}/><button type="button" className="rounded-lg border border-border px-3 py-1.5" onClick={()=>downloadController.current?.abort()}>{cancelDownload}</button></>}{downloadState==="ready"&&<button type="button" className="rounded-lg border border-border px-3 py-1.5" onClick={cancelReady}>{w.close}</button>}</div>}
      {mode === "settings" && (
        <div className="mt-3 flex flex-wrap items-center gap-4">
          <button type="button" disabled={state === "checking"||downloadState==="saving"||downloadState==="ready"||downloadState==="installing"} onClick={() => void check()}
            className="rounded-lg border border-border px-3 py-1.5 text-sm font-medium hover:bg-surface focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50">
            {w.check}
          </button>
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="checkbox" checked={autoEnabled} onChange={(e) => changeAuto(e.target.checked)} />
            {w.automatic}
          </label>
        </div>
      )}
    </section>
  );
}
