// Snapvere by Brendigo
"use strict";
let token = "", busy = false, generation = 0;
const el = id => document.getElementById(id);
const status = message => { el("status").textContent = message; };
const bytes = value => new Intl.NumberFormat("en", {maximumFractionDigits:2}).format(value / 1048576) + " MiB";
async function request(action, options = {}, id = "") {
  const headers = new Headers(options.headers);
  headers.set("Authorization", "Bearer " + token);
  const response = await fetch("api.php?action=" + action + (id ? "&id=" + encodeURIComponent(id) : ""), {
    ...options, headers, cache:"no-store", credentials:"omit", redirect:"error"
  });
  if (!response.ok) throw new Error("Cloud request failed (" + response.status + ").");
  return response;
}
async function refresh(expected = generation) {
  const result = await (await request("list")).json();
  if (expected !== generation) return;
  el("quota").textContent = bytes(result.used) + " / " + bytes(result.quota);
  el("files").replaceChildren();
  for (const file of result.files) {
    const row = document.createElement("article");
    const name = document.createElement("strong"); name.textContent = file.name;
    const details = document.createElement("small"); details.textContent = bytes(file.size) + " · SHA-256 " + file.sha256;
    const download = document.createElement("button"); download.textContent = "Download";
    download.addEventListener("click", () => void run(async () => {
      if (typeof window.showSaveFilePicker === "function") {
        const handle = await window.showSaveFilePicker({suggestedName:file.name});
        const writer = await handle.createWritable();
        try { const response = await request("download", {}, file.id); await response.body.pipeTo(writer); }
        catch (error) { try { await writer.abort(); } catch {} throw error; }
      } else {
        if (file.size > 64 * 1024 * 1024) throw new Error("Use a browser supporting streaming file downloads for this file.");
        const blob = await (await request("download", {}, file.id)).blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a"); link.href = url; link.download = file.name; link.click();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
      }
      status("Download completed.");
    }));
    const remove = document.createElement("button"); remove.textContent = "Delete";
    remove.addEventListener("click", () => {
      if (!confirm("Delete this cloud file? Your local files are not changed.")) return;
      void run(async () => { await request("delete", {method:"DELETE"}, file.id); await refresh(); status("Cloud file deleted."); });
    });
    row.append(name, details, download, remove); el("files").append(row);
  }
  el("library").hidden = false;
}
async function run(operation) {
  if (busy) return;
  busy = true;
  try { await operation(); } catch (error) { status(error.message || "Cloud operation failed."); }
  finally { busy = false; }
}
el("login").addEventListener("submit", event => {
  event.preventDefault();
  void run(async () => {
    generation++; el("library").hidden = true; el("files").replaceChildren();
    token = el("token").value.trim(); el("token").value = "";
    if (!/^[0-9a-f]{64}$/.test(token)) { token = ""; throw new Error("Invalid account access token."); }
    try { await refresh(); status("Connected."); } catch (error) { token = ""; throw error; }
  });
});
el("disconnect").addEventListener("click", () => {
  if (busy) { status("Complete the active operation before disconnecting."); return; }
  generation++; token = ""; el("library").hidden = true; el("files").replaceChildren(); status("Disconnected.");
});
el("upload").addEventListener("submit", event => {
  event.preventDefault();
  const file = el("media").files[0];
  if (!file || !token) return;
  void run(async () => {
    status("Uploading…");
    await request("upload", {method:"PUT", body:file, headers:{"X-File-Name":encodeURIComponent(file.name)}});
    el("media").value = ""; await refresh(); status("Upload completed.");
  });
});
