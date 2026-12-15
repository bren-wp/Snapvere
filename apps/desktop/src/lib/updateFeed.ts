// Snapvere by Brendigo
/**
 * Privacy-preserving release checks and explicitly requested signed-catalog
 * package downloads. No installer is automatically executed. Startup is offline
 * by default; a native save session verifies the downloaded size and SHA-256.
 */
export const UPDATE_FEED_URL = "https://update.snapvere.com/stable.json";
const FULL_RELEASE_URL = "https://update.snapvere.com/release-assets.json";
export const OFFICIAL_DOWNLOAD_URL = "https://snapvere.com/download/tauri/";
export const UPDATE_PRODUCT = "snapvere-tauri-windows";
export const PATCH_PRODUCT = "snapvere-installed-delta-v1";
export const INSTALLER_PRODUCT = "snapvere-installed-upgrade-v1";
/** A Windows-only release feed must never advertise Windows installers on Linux. */
export function canCheckWindowsUpdates(os: string | null): boolean {
  return os === "windows";
}
const MAX_MANIFEST_BYTES = 8192;
const TIMEOUT_MS = 6500;

type Version = readonly [number, number, number];
export type UpdateTarget = Readonly<{ os: "windows" | "linux"; edition: "free" }>;
export type UpdatePackage = Readonly<{ name: string; size: number; sha256: string; from: string; kind: "delta" | "installer"; fullRelease?: true }>;
export type AvailableUpdate = Readonly<{ version: string; notes: string; packages?: readonly UpdatePackage[]; signedCatalog?: string; fullCatalog?: string }>;
export function updateTarget(os: string | null, installed: boolean): UpdateTarget | null {
  return installed && (os === "windows" || os === "linux") ? { os, edition: "free" } : null;
}
export function packageNames(target: UpdateTarget): string[] {
  return target.os === "windows"
    ? ["Snapvere-Update.exe"]
    : ["Snapvere-Linux-Update.svpatch"];
}
export function updateDownloadUrl(version: string, name: string, target: UpdateTarget, from: string, fullRelease = false): string {
  if (!isNewerVersion(version, from) || !packageNames(target).includes(name)) throw new Error("Invalid update package");
  if (fullRelease) {
    if (target.os !== "windows" || name !== "Snapvere-Update.exe") throw new Error("Unsupported full update");
    return "https://update.snapvere.com/releases/v" + version + "/" + name;
  }
  return "https://update.snapvere.com/download.php?" + new URLSearchParams({version, from, package:name}).toString();
}

export function parseVersion(value: string): Version | null {
  if (value.length > 20) return null;
  const match = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/.exec(value);
  if (!match || match[0] !== value) return null;
  const parts = match.slice(1).map(Number);
  if (parts.some((n) => !Number.isSafeInteger(n) || n > 999999)) return null;
  return parts as unknown as Version;
}

export function isNewerVersion(candidate: string, current: string): boolean {
  const next = parseVersion(candidate);
  const installed = parseVersion(current);
  if (!next || !installed) return false;
  for (let i = 0; i < 3; i += 1) {
    if (next[i] !== installed[i]) return next[i] > installed[i];
  }
  return false;
}

/** Server data is only plain text and never controls an external URL. */
export function parseUpdateManifest(raw: unknown, currentVersion: string, target?: UpdateTarget): AvailableUpdate | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Invalid update manifest");
  }
  const record = raw as Record<string, unknown>;
  const installer = record.product === INSTALLER_PRODUCT;
  if ((target ? record.product !== PATCH_PRODUCT && !installer : record.product !== UPDATE_PRODUCT) || typeof record.version !== "string" ||
      !parseVersion(record.version)) {
    throw new Error("Update manifest does not describe the official release channel");
  }
  if (record.download_url !== undefined && record.download_url !== OFFICIAL_DOWNLOAD_URL) {
    throw new Error("Update manifest contains a nonofficial download address");
  }
  if (record.notes !== undefined &&
      (typeof record.notes !== "string" || record.notes.length > 800)) {
    throw new Error("Update release notes are invalid");
  }
  if (!isNewerVersion(record.version, currentVersion)) return null;
  const result = { version: record.version, notes: (record.notes as string | undefined) ?? "" };
  if (!target) return result;
  if (!Array.isArray(record.packages) || record.packages.length > 2 || (installer && record.packages.length !== 1) || record.channel !== "stable") {
    throw new Error("No verified package catalog");
  }
  const names = new Set([
    ...packageNames({os:"windows",edition:"free"}),
    ...packageNames({os:"linux",edition:"free"}),
  ]);
  const packages: UpdatePackage[] = [];
  for (const rawPackage of record.packages) {
    if (!rawPackage || typeof rawPackage !== "object" || Array.isArray(rawPackage)) throw new Error("Invalid package");
    const item = rawPackage as Record<string, unknown>;
    if (typeof item.name !== "string" || !names.delete(item.name) ||
        typeof item.size !== "number" || !Number.isSafeInteger(item.size) || item.size < 1 || item.size > 536870912 ||
        typeof item.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(item.sha256) ||
        item.kind !== (installer ? "installer" : "delta") || (installer && item.name !== "Snapvere-Update.exe") ||
        typeof item.from !== "string" || !isNewerVersion(record.version,item.from)) throw new Error("Invalid package");
    packages.push({name:item.name,size:item.size,sha256:item.sha256,from:item.from,kind:installer?"installer":"delta"});
  }
  const matching = packages.filter(item => packageNames(target).includes(item.name) &&
    (item.kind === "installer" ? target.os === "windows" && !isNewerVersion(item.from,currentVersion) : item.from === currentVersion));
  return {...result, packages:matching};
}

/**
 * Limit response bytes while streaming: checking only text.length *after*
 * response.text() would let a malicious endpoint allocate a huge payload.
 */
async function readManifestBounded(response: Response): Promise<string> {
  if (!response.body) throw new Error("Empty update response");
  const reader = response.body.getReader();
  const bytes = new Uint8Array(MAX_MANIFEST_BYTES);
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > MAX_MANIFEST_BYTES - size) {
        void reader.cancel().catch(() => {});
        throw new Error("Update manifest is too large");
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, size));
}

/** The unsigned empty catalog is informational only. A nonempty installed
 * catalog must be authenticated against an independently provisioned key.
 * The signature binds the exact UTF-8 payload, not a reserialized object. */
export async function authenticateUpdateCatalog(raw: unknown, keyHex: string | undefined): Promise<unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid update catalog");
  const envelope = raw as Record<string, unknown>;
  if (envelope.signed === undefined && envelope.signature === undefined) {
    if (envelope.product === PATCH_PRODUCT && Array.isArray(envelope.packages) && envelope.packages.length === 0) return raw;
    throw new Error("Unsigned update catalog");
  }
  if (Object.keys(envelope).length !== 2 || typeof envelope.signed !== "string" ||
      envelope.signed.length > MAX_MANIFEST_BYTES || typeof envelope.signature !== "string" ||
      !/^[0-9a-f]{128}$/.test(envelope.signature) || !keyHex || !/^[0-9a-f]{64}$/.test(keyHex)) {
    throw new Error("Update catalog has no trusted signature");
  }
  const bytes = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], part => Number.parseInt(part, 16));
  const key = await crypto.subtle.importKey("raw", bytes(keyHex), {name:"Ed25519"}, false, ["verify"]);
  const message = new TextEncoder().encode("Snapvere signed catalog v1\n" + envelope.signed);
  if (!await crypto.subtle.verify({name:"Ed25519"}, key, bytes(envelope.signature), message)) throw new Error("Invalid update catalog signature");
  return JSON.parse(envelope.signed) as unknown;
}

/** The one-click installer cannot execute a delta package. Keep its signed
 * evidence available, but still look for an independently verified full release. */
export function needsFullInstallerInventory(
  available: AvailableUpdate | null,
  target: UpdateTarget | undefined,
  allowFullInventory: boolean,
): boolean {
  return available !== null && allowFullInventory && target?.os === "windows" &&
    !available.packages?.some(item => item.kind === "installer");
}

export async function checkForUpdates(
  currentVersion: string,
  cancelSignal?: AbortSignal,
  target?: UpdateTarget,
  allowFullInventory = false,
): Promise<AvailableUpdate | null> {
  if (!parseVersion(currentVersion)) throw new Error("Invalid installed version");
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (cancelSignal?.aborted) controller.abort();
  else cancelSignal?.addEventListener("abort", abort, { once: true });
  const timeout = setTimeout(abort, TIMEOUT_MS);
  try {
    const response = await fetch(UPDATE_FEED_URL, {
      method: "GET", redirect: "error", credentials: "omit", cache: "no-store",
      referrerPolicy: "no-referrer", signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error("Update check unavailable");
    const bytes = response.headers.get("content-length");
    if (bytes !== null && (!/^\d+$/.test(bytes) || !Number.isSafeInteger(Number(bytes)))) {
      throw new Error("Invalid update content length");
    }
    if (bytes !== null && Number(bytes) > MAX_MANIFEST_BYTES) {
      throw new Error("Update manifest is too large");
    }
    const contentType = response.headers.get("content-type") ?? "";
    if (contentType.split(";", 1)[0].trim().toLowerCase() !== "application/json") {
      throw new Error("Unexpected update response");
    }
    const text = await readManifestBounded(response);
    const raw: unknown = JSON.parse(text);
    const catalog = target ? await authenticateUpdateCatalog(raw, import.meta.env?.VITE_SNAPVERE_UPDATE_PUBLIC_KEY) : raw;
    const parsed = parseUpdateManifest(catalog, currentVersion, target);
    // Pass the exact bounded envelope to the independent native admission gate.
    const available = parsed?.packages?.length ? {...parsed, signedCatalog:text} : parsed;
    if (!available || !needsFullInstallerInventory(available, target, allowFullInventory)) return available;
    // The site inventory is a candidate only. Native admission independently
    // fetches the official GitHub release before allowing any package bytes.
    const responseFull = await fetch(FULL_RELEASE_URL, {
      method: "GET", redirect: "error", credentials: "omit", cache: "no-store",
      referrerPolicy: "no-referrer", signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (responseFull.status === 404) return available;
    if (!responseFull.ok || responseFull.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase() !== "application/json") throw new Error("Full update inventory unavailable");
    const fullCatalog = await readManifestBounded(responseFull);
    const inventory = JSON.parse(fullCatalog) as Record<string, unknown>;
    if (!inventory || inventory.product !== "snapvere-full-release-v1" ||
        inventory.channel !== "stable" || inventory.version !== available.version ||
        !Number.isSafeInteger(inventory.release_id) || Number(inventory.release_id) <= 0 ||
        typeof inventory.source_sha !== "string" || !/^[a-f0-9]{40}$/.test(inventory.source_sha) ||
        !Array.isArray(inventory.packages) || inventory.packages.length !== (isNewerVersion(available.version, "1.0.16") ? 5 : 6)) throw new Error("Invalid full release inventory");
    // Match the native verifier's exact distribution set before offering an update.
    const expected = new Map([
      ["windows-nsis", "Snapvere-Setup.exe"],
      ["windows-portable", "Snapvere-Portable.exe"],
      ["linux-deb-amd64", "Snapvere-Linux-amd64.deb"],
      ["linux-appimage-x86_64", "Snapvere-Linux-x86_64.AppImage"],
      ["windows-nsis-upgrade", "Snapvere-Update.exe"],
    ]);
    if (!isNewerVersion(available.version, "1.0.16")) {
      expected.set("windows-msi", "Snapvere-Setup.msi");
    }
    let entry: {name: string; size: number; sha256: string} | undefined;
    for (const item of inventory.packages) {
      if (!item || typeof item !== "object" || Array.isArray(item) ||
          Object.keys(item).length !== 5 || typeof item.distribution !== "string" ||
          typeof item.name !== "string" || expected.get(item.distribution) !== item.name ||
          item.path !== "/releases/v" + available.version + "/" + item.name ||
          !Number.isSafeInteger(item.size) || item.size < 1000000 || item.size > 536870912 ||
          typeof item.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(item.sha256)) {
        throw new Error("Invalid full release inventory package");
      }
      expected.delete(item.distribution);
      if (item.distribution === "windows-nsis-upgrade") {
        entry = {name:item.name, size:item.size, sha256:item.sha256};
      }
    }
    if (!entry || expected.size !== 0) throw new Error("Incomplete full release inventory");
    return {version:available.version, notes:available.notes, fullCatalog, packages:[{name:entry.name, size:entry.size,
      sha256:entry.sha256, from:currentVersion, kind:"installer", fullRelease:true}]};
  } finally {
    controller.abort();
    clearTimeout(timeout);
    cancelSignal?.removeEventListener("abort", abort);
  }
}

/** Only a different, newer release may re-open a dismissed corner notice. */
export function shouldShowReleaseNotice(
  available: AvailableUpdate | null,
  dismissedVersion: string | null,
): boolean {
  return available !== null && available.version !== dismissedVersion;
}

/** Update checks are strictly opt-in, even for missing/invalid legacy preferences. */
export function autoUpdateChecksEnabled(value: string | null): boolean {
  return value === "true";
}


export type UpdateDownloadSink = Readonly<{
  write:(offset:number,base64:string)=>Promise<void>;
  finish:()=>Promise<void>;
  abort:()=>Promise<void>;
}>;
const DOWNLOAD_BLOCK = 65536;
function base64Block(bytes:Uint8Array):string {
  let text="";
  for(const byte of bytes)text+=String.fromCharCode(byte);
  return btoa(text);
}
/** Caller must select a freshly authenticated catalog entry. Native sink
 * independently verifies exact length and digest before saving. */
export async function downloadUpdatePackage(version:string, target:UpdateTarget, entry:UpdatePackage,
    currentVersion:string, signal:AbortSignal, sink:UpdateDownloadSink,
    onProgress:(received:number,total:number)=>void):Promise<void>{
  let reader:ReadableStreamDefaultReader<Uint8Array>|undefined;
  let committed=false;
  try{
    const compatible = entry.kind==="installer"
      ? target.os==="windows" && parseVersion(entry.from)!==null && !isNewerVersion(entry.from,currentVersion)
      : entry.kind==="delta" && entry.from===currentVersion;
    if(!compatible||!isNewerVersion(version,currentVersion)||!Number.isSafeInteger(entry.size)||
       entry.size<1||entry.size>536870912||!/^[a-f0-9]{64}$/.test(entry.sha256))throw new Error("Invalid update entry");
    const url=updateDownloadUrl(version,entry.name,target,entry.from,entry.fullRelease===true);
    signal.throwIfAborted();
    const response = await fetch(url, {
      method:"GET",credentials:"omit",redirect:"error",cache:"no-store",
      referrerPolicy:"no-referrer",signal,
      headers:{Accept:"application/octet-stream"},
    });
    if(!response.ok||response.status!==200||
       response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase()!=="application/octet-stream"||
       response.headers.get("content-length")!==String(entry.size)||
       response.headers.get("content-encoding")!==null||!response.body){
      await response.body?.cancel().catch(()=>{});
      throw new Error("Invalid update response");
    }
    reader=response.body.getReader();
    let received=0;
    for(;;){
      signal.throwIfAborted();
      const {value,done}=await reader.read();
      if(done)break;
      if(value.byteLength>entry.size-received)throw new Error("Oversized update");
      for(let offset=0;offset<value.byteLength;offset+=DOWNLOAD_BLOCK){
        signal.throwIfAborted();
        const block=value.subarray(offset,Math.min(value.byteLength,offset+DOWNLOAD_BLOCK));
        await sink.write(received,base64Block(block));
        received+=block.byteLength;onProgress(received,entry.size);
      }
    }
    signal.throwIfAborted();
    if(received!==entry.size)throw new Error("Incomplete update");
    await sink.finish();
    // Cancellation may arrive while native SHA-256 verification is running.
    // Revoke the prepared session rather than exposing it as installable.
    signal.throwIfAborted();
    committed=true;
  }finally{
    if(reader){await reader.cancel().catch(()=>{});reader.releaseLock();}
    if(!committed)await sink.abort().catch(()=>{});
  }
}
