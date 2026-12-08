// Snapvere by Brendigo
import React from "react";
import ReactDOM from "react-dom/client";
import "./styles.css";

import Home from "./windows/Home";
import Overlay from "./windows/Overlay";
import Editor from "./windows/Editor";
import Settings from "./windows/Settings";
import RecBar from "./windows/RecBar";
import RecDraw from "./windows/RecDraw";
import RecFrame from "./windows/RecFrame";
import RecPreview from "./windows/RecPreview";
import AppErrorBoundary from "./components/AppErrorBoundary";
import { LanguageProvider } from "./lib/LanguageProvider";

/**
 * Window router.
 * Svaki Tauri prozor učitava `index.html` s hashom koji određuje koji root mountamo:
 *   #overlay?mon=<id>   → selekcija regije
 *   #editor?p=<base64>  → annotation editor
 *   #recbar             → HUD traka dok snimanje traje
 *   #recdraw            → prozirni sloj za crtanje preko snimke
 *   #recframe           → okvir: zatamni sve oko snimanog područja
 *   #settings           → postavke
 *   (default)           → home / galerija
 */
function resolveWindow() {
  const hash = window.location.hash.replace(/^#/, "");
  const [kind, query] = hash.split("?");
  return { kind: kind || "home", params: new URLSearchParams(query ?? "") };
}

// All windows use the approved dark identity, independent of OS appearance.
document.documentElement.setAttribute("data-theme", "dark");
try {
  // Normalize only the obsolete theme preference; keep all other stored data.
  if (localStorage.getItem("snapvere-theme") !== "dark") {
    localStorage.setItem("snapvere-theme", "dark");
  }
} catch {
  // A restricted WebView storage origin must not prevent startup.
}

const { kind, params } = resolveWindow();

let node: React.ReactNode;
switch (kind) {
  case "overlay":
    document.body.classList.add("overlay");
    node = <Overlay />;
    break;
  case "editor":
    node = <Editor pathB64={params.get("p") ?? ""} session={params.get("session") ?? ""} />;
    break;
  case "recbar":
    document.body.classList.add("hud");
    node = <RecBar />;
    break;
  case "recdraw":
    document.body.classList.add("hud");
    node = <RecDraw />;
    break;
  case "recpreview":
    node = <RecPreview />;
    break;
  case "recframe":
    document.body.classList.add("hud");
    node = <RecFrame />;
    break;
  case "settings":
    node = <Settings />;
    break;
  default:
    node = <Home />;
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <AppErrorBoundary><LanguageProvider>{node}</LanguageProvider></AppErrorBoundary>,
);
