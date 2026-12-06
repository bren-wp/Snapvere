// Snapvere by Brendigo
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { readCapturePreferences } from "../lib/capturePreferencesStore";
import { clipboardImportCopy, localImportCopy } from "../lib/clipboardImportCopy";
import { dragCopy } from "../lib/dragCopy";
import { listen } from "@tauri-apps/api/event";
import {
  ArrowUpRight,
  Crop,
  ClipboardPaste,
  FolderOpen,
  Monitor,
  LayoutGrid,
  List,
  FileText,
  RefreshCw,
  Undo2,
  Settings as SettingsIcon,
  Search,
  Video,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  UserRound,
  X,
} from "lucide-react";
import { ipc, type WindowSnapshot } from "../lib/ipc";
import { windowCaptureCopy } from "../lib/windowCaptureCopy";
import { scrollStitchCopy } from "../lib/scrollStitchCopy";
import { desktopBounds, desktopRegionCopy, parseDesktopRegion, regionDraft, type DesktopRegion, type RegionDraft } from "../lib/desktopRegion";
import DesktopRegionMap from "../components/home/DesktopRegionMap";
import { useLanguage } from "../lib/LanguageProvider";
import {
  createGallerySelectionStore,
  mergeUniqueById,
  sortedGalleryCursor,
  GALLERY_ORDERS,
  isGalleryOrder,
  readGalleryOrder,
  writeGalleryOrder,
  type GalleryOrder,
  splitGalleryPage,
  latestRegisteredMedia,
  readGalleryLayout,
  writeGalleryLayout,
  type GalleryLayout,
} from "../lib/galleryPaging";
import type { GalleryFilter, GallerySelection } from "../lib/galleryPaging";
import { galleryStatusCopy } from "../lib/galleryStatusCopy";
import { createGalleryReconciler } from "../lib/galleryReconciliation";
import { galleryKeyboardShortcut } from "../lib/galleryKeyboard";
import type { BatchExportReport, MonitorInfo, RecordDone, Screenshot } from "../lib/types";
import WindowFrame from "../components/WindowFrame";
import HomeRecordingProfiles from "../components/home/HomeRecordingProfiles";
import type { EmbeddedSettingsTab } from "./Settings";
import BrandToast from "../components/BrandToast";
import RecordingError from "../components/RecordingError";
import { recordingDiskCopy } from "../lib/recordingDiskCopy";
import { allDisplaysCopy } from "../lib/allDisplaysCopy";
import { captureScheduleCopy, isCaptureSchedule, runCaptureSchedule, isQuickCaptureFormat, resolveQuickCaptureFormat, quickCaptureCopy, QUICK_IMAGE_FORMATS, type QuickCaptureFormat, type CaptureSchedule } from "../lib/captureSchedule";
import { APP_NAME, STUDIO_ENABLED } from "../lib/edition";
import { proGalleryCopy } from "../lib/proGalleryCopy";
import { PRO_BATCH_LIMIT, incompatibleProImageIds, isProExportPreset, readProExportPreset, writeProExportPreset, removeIncompatibleProImages, retainLoadedProSelection, selectProBatch, summarizeProSelection, type ProExportPreset } from "../lib/proSelection";
import { summarizeProGallery } from "../lib/proInsights";
import ProSavedWorkspace, { smartCollectionsTitle } from "../components/ProSavedWorkspace";
import { readCollections, readExportProfiles, saveExportProfile, deleteExportProfile, type SavedCollection } from "../lib/proSavedWorkspaces";
import { formatMediaSize } from "../lib/mediaFormatting";
import Viewer from "../components/Viewer";
import CaptureCard from "../components/home/CaptureCard";
import MediaActionsDialog from "../components/home/MediaActionsDialog";
import BatchMetadataActions from "../components/home/BatchMetadataActions";
import { profileBatchWorkspaceCopy } from "../lib/profileBatchWorkspaceCopy";
import ManualCollections, { manualCollectionsTitle } from "../components/home/ManualCollections";
import LibraryIndexPanel, { libraryIndexTitle } from "../components/home/LibraryIndexPanel";
import MoveRecoveryPanel, { moveRecoveryTitle } from "../components/home/MoveRecoveryPanel";
import BrandMark from "../components/BrandMark";
import { cloudAccountRecoveryTitle, cloudPasswordRecoveryTitle, cloudAccountTitles, cloudRegistrationTitle, cloudMfaTitle, cloudLegacyLoginTitle, cloudVerifyTitle, cloudResetTitle, cloudLegacyResetTitle, cloudCenterTitle, isCloudAccountSection, type CloudWorkspaceMode } from "../lib/cloudAuthCopy";
import ShareCaptureDialog from "../components/ShareCaptureDialog";
import EmptyGallery from "../components/home/EmptyGallery";
import UpdateNotice from "../components/UpdateNotice";
import { quarantineCopy } from "../lib/quarantineCopy";
import { sidebarCopy } from "../lib/homeNavigationCopy";

type Filter = GalleryFilter;
type Workspace = "studio" | "library" | "smart" | "manual" | "index" | "recovery" | "profiles" | "settings" | "cloud";
const EmbeddedSettings = lazy(() => import("./Settings"));
const CloudLibraryPanel = lazy(() => import("../components/home/CloudLibraryPanel"));
const PAGE_SIZE = 120;

export default function Home() {
  const { t, language } = useLanguage();
  const clipboardText = clipboardImportCopy(language);
  const galleryText = galleryStatusCopy(language);
  const proText = proGalleryCopy(language);
  const batchWorkspaceCopy = profileBatchWorkspaceCopy(language);
  const scrollText = scrollStitchCopy(language);
  const [workspace, setWorkspace] = useState<Workspace>("studio");
  const [settingsTab, setSettingsTab] = useState<EmbeddedSettingsTab>("capture");
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [cloudMode, setCloudMode] = useState<CloudWorkspaceMode>("login");
  const [cloudConnected, setCloudConnected] = useState(false);
  const cloudConnectedRef = useRef(false);
  const cloudWorkspaceRef = useRef<Workspace>("studio");
  cloudWorkspaceRef.current = workspace;
  const [cloudOpen, setCloudOpen] = useState(false);
  const [cloudOperationRunning, setCloudOperationRunning] = useState(false);
  const [cloudVisited, setCloudVisited] = useState(false);
  const accountDialog = useRef<HTMLDialogElement>(null);
  const previousCloudWorkspace = useRef<Exclude<Workspace, "cloud">>("studio");
  const openCloud = (mode: CloudWorkspaceMode) => {
    // Reopen the current surface during an in-flight operation; switching
    // away from Backup & sync must not unmount an active native copy session.
    setViewId(null);
    if (!cloudOperationRunning) setCloudMode(mode);
    if (workspace !== "cloud") previousCloudWorkspace.current = workspace;
    if (cloudConnected) setWorkspace("cloud");
    setCloudVisited(true);
    setCloudOpen(true);
  };
  const handleCloudConnected = useCallback((connected: boolean) => {
    const wasConnected = cloudConnectedRef.current;
    cloudConnectedRef.current = connected;
    setCloudConnected(connected);
    if (connected) setWorkspace("cloud");
    else {
      if (wasConnected && cloudWorkspaceRef.current !== "cloud") setCloudOpen(false);
      setWorkspace(previous => previous === "cloud" ? previousCloudWorkspace.current : previous);
    }
    setCloudMode(previous => connected
      ? (isCloudAccountSection(previous) ? previous : "account")
      : (isCloudAccountSection(previous) ? "login" : previous));
  }, []);
  const cloudVisible = cloudOpen && (!cloudConnected || workspace === "cloud");
  const closeCloud = () => {
    setCloudOpen(false);
    setWorkspace(previous => previous === "cloud" ? previousCloudWorkspace.current : previous);
  };
  useEffect(() => {
    if (cloudConnected && workspace !== "cloud" && cloudOpen) setCloudOpen(false);
  }, [cloudConnected, workspace, cloudOpen]);
  useEffect(() => {
    const dialog = accountDialog.current;
    if (!dialog) return;
    // Keep the same mounted session and copy job when changing presentation.
    // Authentication retains the reference 10 modal; signed-in tools are inline.
    if (!cloudVisible) {
      if (dialog.open) dialog.close();
      return;
    }
    const modal = !cloudConnected;
    if (dialog.open && dialog.matches(":modal") !== modal) dialog.close();
    if (!dialog.open) {
      if (modal) dialog.showModal();
      else dialog.show();
    }
  }, [cloudVisible, cloudVisited, cloudConnected]);
  const [compactNavigation, setCompactNavigation] = useState(false);
  const workspaceContent = useRef<HTMLDivElement>(null);
  const pendingSearchFocus = useRef(false);
  const [items, setItems] = useState<Screenshot[]>([]);
  const [layout, setLayout] = useState<GalleryLayout>(readGalleryLayout);
  const [order, setOrder] = useState<GalleryOrder>(readGalleryOrder);
  const currentOrder = useRef(order);
  const [recentSaved, setRecentSaved] = useState<Screenshot | null>(null);
  const captureLock = useRef(false);
  const noteSaved = useCallback((shot: Screenshot) => {
    setRecentSaved(previous => latestRegisteredMedia(previous, shot));
  }, []);
  const [proBatchMode, setProBatchMode] = useState(false);
  const [dedicatedBatchWorkspace, setDedicatedBatchWorkspace] = useState(false);
  const [proSelected, setProSelected] = useState<Set<string>>(() => new Set());
  const [proExportBusy, setProExportBusy] = useState(false);
  const [proExportReport, setProExportReport] = useState<BatchExportReport | null>(null);
  const [proExportPreset, setProExportPreset] = useState<ProExportPreset>(() => STUDIO_ENABLED ? readProExportPreset() : "original");
  const proExportLock = useRef(false);
  const activeFileBatch = useRef<string | null>(null);
  const [collections, setCollections] = useState<SavedCollection[]>(() => STUDIO_ENABLED ? readCollections() : []);
  const [collectionsReady, setCollectionsReady] = useState(false);
  const [collectionsError, setCollectionsError] = useState(false);
  const [exportProfiles, setExportProfiles] = useState(() => STUDIO_ENABLED ? readExportProfiles() : []);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [galleryError, setGalleryError] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [activeSelection] = useState(createGallerySelectionStore);
  const [toast, setToast] = useState<string | null>(null);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [captureBusy, setCaptureBusy] = useState(false);
  const [captureMonitors, setCaptureMonitors] = useState<MonitorInfo[]>([]);
  const [captureSchedule, setCaptureSchedule] = useState<CaptureSchedule>("single");
  const scheduleText = captureScheduleCopy(language);
  const quickText = quickCaptureCopy(language);
  const [quickFormat, setQuickFormat] = useState<QuickCaptureFormat>("default");
  const [screenshotCursor, setScreenshotCursor] = useState<boolean | null>(null);
  const [cursorSaving, setCursorSaving] = useState(false);
  const cursorSaveLock = useRef(false);
  useEffect(() => {
    let active = true;
    void ipc.getScreenshotCursor().then(value => {
      if (active) setScreenshotCursor(typeof value === "boolean" ? value : null);
    }).catch(() => { if (active) setScreenshotCursor(null); });
    return () => { active = false; };
  }, []);
  const changeScreenshotCursor = async (enabled: boolean) => {
    if (cursorSaveLock.current || screenshotCursor === null || captureBusy) return;
    cursorSaveLock.current = true;
    setCursorSaving(true);
    try {
      await ipc.setScreenshotCursor(enabled);
      setScreenshotCursor(enabled);
    } catch {
      setToast(t("Could not save setting:"));
    } finally {
      cursorSaveLock.current = false;
      setCursorSaving(false);
    }
  };
  const [captureDestination, setCaptureDestination] = useState<string | null>(null);
  const destinationRequest = useRef(0);
  const refreshCaptureDestination = useCallback(async () => {
    const request = ++destinationRequest.current;
    try {
      const destination = await ipc.getCaptureDestination();
      if (request === destinationRequest.current) {
        setCaptureDestination(typeof destination === "string" && destination.trim() ? destination : null);
      }
    } catch {
      if (request === destinationRequest.current) setCaptureDestination(null);
    }
  }, []);
  useEffect(() => {
    const refresh = () => { void refreshCaptureDestination(); };
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      destinationRequest.current += 1;
      window.removeEventListener("focus", refresh);
    };
  }, [refreshCaptureDestination]);
  const windowText = windowCaptureCopy(language);
  const [captureWindows, setCaptureWindows] = useState<WindowSnapshot[]>([]);
  const [desktopDraft, setDesktopDraft] = useState<RegionDraft | null>(null);
  const desktopText = desktopRegionCopy(language);
  const desktopSelection = desktopDraft ? parseDesktopRegion(desktopDraft, captureMonitors) : null;
  const availableDesktop = desktopBounds(captureMonitors);
  const [linuxQuarantine, setLinuxQuarantine] = useState(false);
  const [nativeMp4Preview, setNativeMp4Preview] = useState(false);
  const importText = localImportCopy(language, nativeMp4Preview);
  const dragText = dragCopy(language);
  const [dropBusy, setDropBusy] = useState(false);
  const [dropHover, setDropHover] = useState(false);
  const [nativeFileOperations, setNativeFileOperations] = useState(false);
  const [restoreBusy, setRestoreBusy] = useState(false);
  const restoreLock = useRef(false);
  const recoveryText = quarantineCopy(language);
  useEffect(() => {
    if (!STUDIO_ENABLED) return;
    let active = true;
    void ipc.loadSmartCollections(readCollections()).then(entries => {
      if (!Array.isArray(entries)) throw new Error("Invalid smart collection catalog");
      if (active) { setCollections(entries); setCollectionsReady(true); setCollectionsError(false); }
    }).catch(() => { if (active) setCollectionsError(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void ipc.getPlatformCapabilities().then((platform) => {
      if (active) {
        setLinuxQuarantine(platform?.os === "linux");
        setNativeMp4Preview(platform?.os === "windows");
        setNativeFileOperations(platform?.os === "windows" || platform?.os === "linux");
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, []);
  /** Otvoren u pregledniku (id, ne indeks — lista se osvježava ispod njega). */
  const [viewId, setViewId] = useState<string | null>(null);
  const viewerOrigin = useRef<HTMLElement | null>(null);
  const openViewer = useCallback((id: string) => {
    viewerOrigin.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setViewId(id);
  }, []);
  useEffect(() => {
    if (workspace !== "studio" && workspace !== "library") setViewId(null);
  }, [workspace]);
  const [shareCapture, setShareCapture] = useState<Screenshot | null>(null);
  const [mediaActions, setMediaActions] = useState<Screenshot | null>(null);
  const galleryRequest = useRef(0);
  const loadedRevision = useRef<string | null>(null);
  const pagingBusy = useRef(false);
  const pagingToken = useRef(0);
  const pageCursor = useRef<ReturnType<typeof sortedGalleryCursor>>(undefined);
  const loadedItems = useRef<Screenshot[]>([]);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    workspaceContent.current?.scrollTo({ top: 0 });
    if (pendingSearchFocus.current && workspace === "library") {
      pendingSearchFocus.current = false;
      searchInput.current?.focus();
      searchInput.current?.select();
    }
  }, [workspace]);

  // A new query, refresh, or deletion must supersede any older page request.
  // Tokens also keep an obsolete promise's finally block from clearing the
  // busy indicator of a newer request.
  const invalidatePaging = useCallback(() => {
    pagingToken.current += 1;
    pagingBusy.current = false;
    setLoadingMore(false);
  }, []);

  const applyCollection = (collection: GallerySelection) => {
    if (proExportLock.current) return;
    setWorkspace("library");
    const current = activeSelection.snapshot();
    if (current.query === collection.query && current.filter === collection.filter) return;
    galleryRequest.current += 1;
    invalidatePaging();
    loadedItems.current = [];
    activeSelection.setQuery(collection.query);
    activeSelection.setFilter(collection.filter);
    setQuery(collection.query);
    setFilter(collection.filter);
    setGalleryError(false);
    setItems([]);
    setLoading(true);
    setHasMore(false);
    pageCursor.current = undefined;
  };

  const load = useCallback(async () => {
    // Always read the latest selection: captures, clipboard imports and native
    // events can finish after a user changes the gallery category or query.
    const { query: currentQuery, filter: currentFilter } = activeSelection.snapshot();
    const sortOrder = currentOrder.current;
    const request = ++galleryRequest.current;
    invalidatePaging();
    setLoading(true);
    setGalleryError(false);
    try {
      // Read before the page: a concurrent commit can cause a harmless extra
      // refresh, but a post-page revision read could hide a missed change.
      const revision = await ipc.getGalleryRevision().catch(() => null);
      const res = currentQuery.trim()
        ? await ipc.searchScreenshots(currentQuery, PAGE_SIZE + 1, 0, currentFilter, undefined, sortOrder)
        : await ipc.listScreenshots(PAGE_SIZE + 1, 0, currentFilter, undefined, sortOrder);
      if (request === galleryRequest.current) {
        const { page, hasMore: more } = splitGalleryPage(res, PAGE_SIZE);
        loadedRevision.current = revision;
        pageCursor.current = sortedGalleryCursor(page);
        loadedItems.current = page;
        setItems(page);
        setHasMore(more);
      }
    } catch (e) {
      console.error(e);
      if (request === galleryRequest.current) {
        setGalleryError(true);
        setToast(t("Could not load the gallery"));
      }
    } finally {
      if (request === galleryRequest.current) setLoading(false);
    }
  }, [t, invalidatePaging, activeSelection]);

  const loadMore = useCallback(async () => {
    if (pagingBusy.current || loading || !hasMore) return;
    pagingBusy.current = true;
    const pageToken = ++pagingToken.current;
    const request = galleryRequest.current;
    const cursor = pageCursor.current;
    if (!cursor) {
      pagingBusy.current = false;
      return;
    }
    const { query: currentQuery, filter: currentFilter } = activeSelection.snapshot();
    const sortOrder = currentOrder.current;
    setLoadingMore(true);
    try {
      const res = currentQuery.trim()
        ? await ipc.searchScreenshots(currentQuery, PAGE_SIZE + 1, 0, currentFilter, cursor, sortOrder)
        : await ipc.listScreenshots(PAGE_SIZE + 1, 0, currentFilter, cursor, sortOrder);
      if (request !== galleryRequest.current) return;
      const { page, hasMore: more } = splitGalleryPage(res, PAGE_SIZE);
      if (page.length > 0) pageCursor.current = sortedGalleryCursor(page);
      const merged = mergeUniqueById(loadedItems.current, page);
      loadedItems.current = merged;
      setItems(merged);
      setHasMore(more);
    } catch (error) {
      if (request === galleryRequest.current) {
        setToast(`${t("Could not load older captures:")} ${String(error)}`);
      }
    } finally {
      if (pageToken === pagingToken.current) {
        pagingBusy.current = false;
        setLoadingMore(false);
      }
    }
  }, [hasMore, loading, activeSelection, t]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => {
      clearTimeout(t);
      galleryRequest.current += 1;
    };
  }, [query, filter, order, load]);

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const action = galleryKeyboardShortcut(
        event.key, event.ctrlKey, event.metaKey, event.altKey, event.shiftKey,
      );
      if (action === "refresh") {
        // F5 must never hard-reload the WebView and disrupt unsaved work.
        // While Viewer is open or a refresh is pending, consume but do not run.
        event.preventDefault();
        if (!viewId && !loading && !event.repeat) void load();
      } else if (action === "search" && !viewId && searchInput.current) {
        event.preventDefault();
        if (!event.repeat) {
          if (workspace !== "studio" && workspace !== "library") {
            pendingSearchFocus.current = true;
            setWorkspace("library");
          } else {
            searchInput.current.focus();
            searchInput.current.select();
          }
        }
      }
    };
    // Capture global shortcuts before local card or dialog handlers run.
    // F5 must not hard-reload the WebView while a gallery control owns focus.
    window.addEventListener("keydown", onShortcut, true);
    return () => window.removeEventListener("keydown", onShortcut, true);
  }, [load, loading, viewId, workspace]);

  // Fokus i periodična provjera dijele isti zahtjev; ne resetiraj stranice
  // ako se trajna revizija galerije nije promijenila.
  useEffect(() => {
    if (loading || loadingMore) return;
    const reconciliation = createGalleryReconciler({
      readRevision: () => ipc.getGalleryRevision(),
      loadedRevision: () => loadedRevision.current,
      requestGeneration: () => galleryRequest.current,
      refresh: load,
      needsRefresh: () => galleryError,
    });
    const check = () => { void reconciliation.check(); };
    const un = getCurrentWindow().onFocusChanged(({ payload }) => {
      if (payload) check();
    });
    const onVisibilityChange = () => { if (!document.hidden) check(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    const interval = window.setInterval(() => {
      if (!document.hidden) check();
    }, 3000);
    return () => {
      reconciliation.dispose();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      void un.then((unsubscribe) => unsubscribe()).catch(() => undefined);
    };
  }, [load, loading, loadingMore, galleryError]);

  // Capture and recording events provide low-latency updates across windows.
  useEffect(() => {
    const subs = [
      listen<RecordDone>("snapvere:rec-done", (e) => {
        const { error, cancelled, screenshot, stoppedForDisk } = e.payload;
        if (error) {
          console.error("Recording error stored locally", error);
          setRecordingError(error);
        }
        else if (!cancelled) {
          if (screenshot) {
            noteSaved(screenshot);
            setToast(stoppedForDisk ? recordingDiskCopy[language] : t("Recording saved"));
          } else {
            setRecordingError(t("Recording failed. Open Diagnostics for details."));
          }
          void load();
        }
      }),
      listen<Screenshot>("snapvere:shot-saved", (event) => { noteSaved(event.payload); void load(); }),
      listen<boolean>("snapvere:drop-busy", event => setDropBusy(event.payload)),
      listen<boolean>("snapvere:drop-hover", event => setDropHover(event.payload)),
      listen<{ imported: number; rejected: number }>("snapvere:drop-result", event => {
        setToast(dragCopy(language).result + ": " + event.payload.imported + " · " + dragCopy(language).rejected + ": " + event.payload.rejected);
        void load();
      }),
      listen<string>("snapvere:toast", (e) => setToast(t(e.payload))),
      listen<string>("snapvere:recording-error", (e) => setRecordingError(e.payload)),
    ];
    return () => {
      subs.forEach((x) => void x.then((un) => un()).catch(() => undefined));
    };
  }, [load, t, language, noteSaved]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2600);
    return () => clearTimeout(t);
  }, [toast]);

  // SQL applies the selected category before LIMIT/OFFSET, so older media
  // cannot disappear merely because recent captures belong to another kind.
  const visible = items;
  const hiddenRecent = !loading && !galleryError && recentSaved &&
    (query.trim() || filter !== "all" || order !== "newest") && !visible.some(item => item.id === recentSaved.id)
    ? recentSaved : null;
  const changeLayout = (next: GalleryLayout) => { setLayout(next); writeGalleryLayout(next); };
  const changeOrder = (next: GalleryOrder) => {
    if (proExportLock.current || currentOrder.current === next) return;
    galleryRequest.current += 1;
    invalidatePaging();
    currentOrder.current = next;
    setOrder(next);
    writeGalleryOrder(next);
    loadedItems.current = [];
    setItems([]);
    setLoading(true);
    setGalleryError(false);
    setHasMore(false);
    pageCursor.current = undefined;
  };
  const proInsights = STUDIO_ENABLED ? summarizeProGallery(visible) : null;
  const proBatchSummary = STUDIO_ENABLED && proBatchMode ? summarizeProSelection(proSelected, visible) : null;
  const incompatibleCount = STUDIO_ENABLED && proBatchMode && proExportPreset !== "original"
    ? incompatibleProImageIds(proSelected, visible).size : 0;

  const toggleProItem = (id: string) => {
    if (!STUDIO_ENABLED || proExportLock.current) return;
    setProSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else if (next.size < PRO_BATCH_LIMIT) next.add(id);
      else setToast(proText.limit);
      return next;
    });
  };

  const changeBatchTag = async (tag: string, add: boolean) => {
    if (!STUDIO_ENABLED || proExportLock.current || !proSelected.size) throw new Error("Batch unavailable");
    proExportLock.current = true;
    setProExportBusy(true);
    try {
      await ipc.changeBatchMediaTag([...proSelected], tag, add);
      await load();
    } finally {
      proExportLock.current = false;
      setProExportBusy(false);
    }
  };

  const runBatchFileOperation = async (operation: "duplicate" | "move" | "delete") => {
    if (!STUDIO_ENABLED || proExportLock.current || !proSelected.size) throw new Error("Batch unavailable");
    const operationId = crypto.randomUUID();
    const ids = [...proSelected];
    activeFileBatch.current = operationId;
    proExportLock.current = true;
    setProExportBusy(true);
    try {
      const report = operation === "duplicate" ? await ipc.duplicateGalleryBatch(ids, operationId)
        : operation === "move" ? await ipc.moveGalleryBatch(ids, operationId)
        : await ipc.deleteGalleryBatch(ids, operationId);
      if (report.cancelled && !report.items.length) return report;
      const succeeded = new Set(report.items.filter(item => item.succeeded).map(item => item.id));
      setProSelected(new Set(ids.filter(id => !succeeded.has(id))));
      if (operation === "delete") {
        setRecentSaved(previous => previous && succeeded.has(previous.id) ? null : previous);
      }
      await load();
      return report;
    } finally {
      activeFileBatch.current = null;
      proExportLock.current = false;
      setProExportBusy(false);
    }
  };
  const joinScrollSelection = async () => {
    if (!STUDIO_ENABLED || proExportLock.current || proSelected.size !== 2) return;
    const [topId, bottomId] = [...proSelected];
    proExportLock.current = true;
    setProExportBusy(true);
    try {
      noteSaved(await ipc.joinScrollCaptures(topId, bottomId));
      setProSelected(new Set());
      await load();
      setToast(scrollText.saved);
    } catch (error) {
      console.error("Scroll capture join failed", error);
      setToast(scrollText.failed);
    } finally {
      proExportLock.current = false;
      setProExportBusy(false);
    }
  };
  const cancelFileBatch = async () => {
    const operationId = activeFileBatch.current;
    return operationId ? ipc.cancelGalleryBatch(operationId) : false;
  };

  const exportProSelection = async () => {
    if (!STUDIO_ENABLED || proExportLock.current || !proSelected.size || incompatibleCount > 0) return;
    proExportLock.current = true;
    setProExportBusy(true);
    try {
      const report = await ipc.proExportBatch([...proSelected], proExportPreset);
      if (report.cancelled) return;
      const failed = report.items.filter(item => !item.succeeded);
      const count = report.items.length - failed.length;
      setProExportReport(report);
      setProSelected(new Set(failed.map(item => item.id)));
      setToast(failed.length ? `${proText.exported(count)} (${count}/${report.items.length}). ${proText.failed}` : proText.exported(count));
    } catch (error) {
      console.error("Local Pro batch export failed", error);
      setToast(proText.failed);
    } finally {
      proExportLock.current = false;
      setProExportBusy(false);
    }
  };

  const onDelete = useCallback(async (s: Screenshot) => {
    if (proExportLock.current) return false;
    try {
      if (!await ipc.deleteScreenshot(s.id)) return false;
      setRecentSaved(previous => previous?.id === s.id ? null : previous);
      setProSelected((prev) => { const next = new Set(prev); next.delete(s.id); return next; });
      // Even a row outside the visible page may be in an outstanding SQL
      // response. Supersede every pending request after confirmed deletion,
      // and reload the current criteria rather than the old visible filter.
      const remaining = loadedItems.current.filter((item) => item.id !== s.id);
      loadedItems.current = remaining;
      setItems(remaining);
      await load();
      return true;
    } catch (e) {
      setToast(`${t("Could not delete capture:")} ${String(e)}`);
      return false;
    }
  }, [t, load]);

  const copyPath = useCallback(async (s: Screenshot) => {
    try {
      await ipc.copyMediaPath(s.id);
      setToast(t("File path copied"));
    } catch (error) {
      setToast(`${t("Copy file path")}: ${String(error)}`);
    }
  }, [t]);

  const reveal = useCallback(async (s: Screenshot) => {
    try {
      await ipc.revealMedia(s.id);
    } catch (e) {
      console.error("Cannot reveal local gallery file", e);
      setToast(t("Could not open the image. Invalid capture reference."));
    }
  }, [t]);

  const closeViewer = useCallback(() => {
    setViewId(null);
    const origin = viewerOrigin.current;
    viewerOrigin.current = null;
    requestAnimationFrame(() => {
      if (origin?.isConnected && origin.getClientRects().length) origin.focus({ preventScroll: true });
    });
  }, []);

  const captureRegion = async () => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    try {
      await getCurrentWindow().hide();
      await ipc.beginRegionCapture();
    } catch (e) {
      await getCurrentWindow().show().catch(console.error);
      console.error("Local capture error", e);
      setToast(t("Screen capture failed. Open Diagnostics for details."));
    } finally {
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const captureFull = async (monitorId?: number, allMonitorIds?: number[], expectedMonitors?: MonitorInfo[]) => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    const win = getCurrentWindow();
    let hidden = false;
    let saved = 0;
    const mode = captureSchedule;
    try {
      setCaptureWindows([]);
      setDesktopDraft(null);
      if (monitorId === undefined && allMonitorIds === undefined) {
        const monitors = await ipc.listMonitors();
        if (!Array.isArray(monitors) || monitors.length === 0) throw new Error("No displays available");
        if (monitors.length > 1) {
          setCaptureMonitors(monitors);
          return;
        }
        monitorId = monitors[0].id;
        expectedMonitors = monitors;
      }
      if (!expectedMonitors?.length) throw new Error("Display selection is missing");
      const snapshot = expectedMonitors;
      setCaptureMonitors([]);
      // Hide our own gallery before the OS takes its framebuffer snapshot.
      // A short compositor delay prevents the disappearing WebView from being
      // captured on slower Windows / WebView2 devices.
      await win.hide();
      hidden = true;
      await new Promise<void>((resolve) => setTimeout(resolve, 180));
      const { format: persistedFormat, quality } = await readCapturePreferences();
      const format = resolveQuickCaptureFormat(quickFormat, persistedFormat);
      await runCaptureSchedule(mode,
        () => ipc.captureFullscreen(format, quality, snapshot, monitorId, allMonitorIds),
        shot => { saved++; noteSaved(shot); });
      await load();
      setToast(mode === "burst" ? scheduleText.saved : t("Full-screen screenshot saved."));
    } catch (e) {
      console.error("Local full-screen capture error", e);
      if (saved > 0) {
        await load().catch(console.error);
        setToast(scheduleText.interrupted);
      } else {
        setToast(t("Screen capture failed. Open Diagnostics for details."));
      }
    } finally {
      if (hidden) {
        await win.show().catch(console.error);
        await win.setFocus().catch(console.error);
      }
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const captureDesktopArea = async (region: DesktopRegion) => {
    if (captureLock.current || !desktopSelection) return;
    captureLock.current = true;
    setCaptureBusy(true);
    const win = getCurrentWindow();
    const snapshot = captureMonitors;
    let hidden = false;
    try {
      setDesktopDraft(null);
      setCaptureMonitors([]);
      const { format, quality } = await readCapturePreferences();
      await win.hide();
      hidden = true;
      await new Promise<void>(resolve => setTimeout(resolve, 180));
      noteSaved(await ipc.captureDesktopRegion(format, quality, snapshot, region));
      await load();
      setToast(desktopText.saved);
    } catch (error) {
      console.error("Cross-monitor capture failed", error);
      setToast(t("Screen capture failed. Open Diagnostics for details."));
    } finally {
      if (hidden) {
        await win.show().catch(console.error);
        await win.setFocus().catch(console.error);
      }
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const chooseCaptureWindow = async () => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    try {
      setCaptureMonitors([]);
      setDesktopDraft(null);
      const windows = await ipc.listCaptureWindows();
      setCaptureWindows(windows);
      if (!windows.length) setToast(windowText.empty);
    } catch (error) {
      console.error("Window selection failed", error);
      setCaptureWindows([]);
      setToast(windowText.failed);
    } finally {
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const captureSelectedWindow = async (expected: WindowSnapshot | null) => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    const win = getCurrentWindow();
    let hidden = false;
    try {
      setCaptureWindows([]);
      setCaptureMonitors([]);
      setDesktopDraft(null);
      // Check availability before hiding the UI for active-window capture.
      if (expected === null && !(await ipc.listCaptureWindows()).length) {
        setToast(windowText.empty);
        return;
      }
      const { format, quality } = await readCapturePreferences();
      await win.hide();
      hidden = true;
      await new Promise<void>(resolve => setTimeout(resolve, expected ? 180 : 3000));
      noteSaved(await ipc.captureWindow(format, quality, expected));
      await load();
      setToast(windowText.saved);
    } catch (error) {
      console.error("Native window capture failed", error);
      setToast(windowText.failed);
    } finally {
      if (hidden) {
        await win.show().catch(console.error);
        await win.setFocus().catch(console.error);
      }
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const importFromClipboard = async () => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    try {
      noteSaved(await ipc.importClipboardImage());
      await load();
      setToast(clipboardText.saved);
    } catch (error) {
      console.error("User-initiated clipboard import failed", error);
      setToast(clipboardText.failed);
    } finally {
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };

  const importFromFile = async () => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    try {
      const shot = await ipc.importLocalImage();
      if (!shot) return;
      noteSaved(shot);
      await load();
      setToast(importText.saved);
    } catch (error) {
      console.error("Local image import failed", error);
      setToast(importText.failed);
    } finally {
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };

  const recordArea = async () => {
    if (captureLock.current) return;
    captureLock.current = true;
    setCaptureBusy(true);
    try {
      setRecordingError(null);
      // Native dispatcher hides Home only after it accepts the request.
      await ipc.beginRegionCapture("record");
    } catch (e) {
      await getCurrentWindow().show().catch(console.error);
      console.error("Local recording error", e);
      setRecordingError(String(e));
    } finally {
      captureLock.current = false;
      setCaptureBusy(false);
    }
  };
  const openCaptureFolder = async () => {
    try {
      await ipc.openCaptureFolder();
    } catch (error) {
      console.error("Local capture folder open error", error);
      setToast(t("Cannot open capture folder:"));
    }
  };
  const openSettings = useCallback((tab: EmbeddedSettingsTab = "capture") => {
    setViewId(null);
    setDedicatedBatchWorkspace(false);
    setSettingsTab(tab);
    setSettingsRevision(previous => previous + 1);
    setWorkspace("settings");
  }, []);

  useEffect(() => {
    let active = true;
    let stop: (() => void) | undefined;
    const consume = () => {
      void ipc.takeSettingsRequest().then(requested => {
        if (active && requested) openSettings();
      }).catch(error => console.error("Settings navigation failed", error));
    };
    void listen("snapvere:open-settings", consume).then(unlisten => {
      if (!active) { unlisten(); return; }
      stop = unlisten;
      consume();
    }).catch(error => console.error("Settings navigation listener failed", error));
    return () => { active = false; stop?.(); };
  }, [openSettings]);

  const navigation: { id: Workspace; label: string; icon: typeof Crop }[] = [
    { id: "studio", label: t("Capture"), icon: Crop },
    { id: "library", label: t("Library"), icon: LayoutGrid },
    ...(STUDIO_ENABLED ? [
      { id: "smart" as const, label: smartCollectionsTitle(language), icon: Layers },
      { id: "manual" as const, label: manualCollectionsTitle(language), icon: FolderOpen },
      { id: "index" as const, label: libraryIndexTitle(language), icon: Search },
      { id: "recovery" as const, label: moveRecoveryTitle(language), icon: Undo2 },
    ] : []),
  ];
  const collapseLabel = sidebarCopy[language][compactNavigation ? 1 : 0];
  const [accountTitle, signInTitle] = cloudAccountTitles(language);
  const registerTitle = cloudRegistrationTitle(language);
  const dialogTitle = cloudConnected ? cloudCenterTitle(language) : cloudMode === "register" ? registerTitle : cloudMode === "recovery" ? cloudPasswordRecoveryTitle(language) : cloudMode === "legacy" ? cloudAccountRecoveryTitle(language) : cloudMode === "legacy-login" ? cloudLegacyLoginTitle(language) : cloudMode === "mfa" || cloudMode === "reset-mfa" ? cloudMfaTitle(language) : cloudMode === "verify" ? cloudVerifyTitle(language) : cloudMode === "reset" ? cloudResetTitle(language) : cloudMode === "legacy-reset" ? cloudLegacyResetTitle(language) : signInTitle;
  const accountEntry = !cloudConnected && (cloudMode === "login" || cloudMode === "register");
  const accountHeader = STUDIO_ENABLED ? (
    <div className="snapvere-home-account">
      {cloudConnected ? (
        <button type="button" className="snapvere-btn-secondary snapvere-account-action"
          onClick={() => openCloud("account")} aria-label={accountTitle} aria-pressed={workspace === "cloud"}>
          <UserRound size={17} aria-hidden="true" />{accountTitle}
        </button>
      ) : <>
        <button type="button" className="snapvere-btn-secondary snapvere-account-action"
          onClick={() => openCloud("login")}>{signInTitle}</button>
        <button type="button" className="snapvere-btn-primary snapvere-account-action"
          onClick={() => openCloud("register")}>{registerTitle}</button>
      </>}
    </div>
  ) : undefined;
  return (
    <WindowFrame title={APP_NAME} headerActions={accountHeader}>
      {/* Keep native capture commands unchanged; only their visual priority changes. */}
      {recordingError && <RecordingError detail={recordingError} onDismiss={() => setRecordingError(null)} />}
      <div className="snapvere-home-layout" data-compact={compactNavigation}>
        <nav className="snapvere-home-nav" aria-label={t("Library")}>
          {navigation.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} className="snapvere-home-nav-button"
              aria-current={workspace === id && !(id === "library" && dedicatedBatchWorkspace && proBatchMode) ? "page" : undefined} aria-label={label} title={label}
              onClick={() => { setViewId(null); setDedicatedBatchWorkspace(false); setWorkspace(id); }}>
              <Icon size={19} aria-hidden="true" /><span>{label}</span>
            </button>
          ))}
          {STUDIO_ENABLED && <>
            <div className="snapvere-home-nav-divider" />
            <button type="button" className="snapvere-home-nav-button" aria-label={proText.profiles} title={proText.profiles} aria-current={workspace === "profiles" ? "page" : undefined}
              onClick={() => { setDedicatedBatchWorkspace(false); setWorkspace("profiles"); }}><Video size={19} aria-hidden="true" /><span>{proText.profiles}</span></button>
            <button type="button" className="snapvere-home-nav-button" aria-label={proText.batchTools} title={proText.batchTools} aria-current={workspace === "library" && proBatchMode && dedicatedBatchWorkspace ? "page" : undefined} aria-pressed={workspace === "library" && proBatchMode && dedicatedBatchWorkspace}
              disabled={proExportBusy} onClick={() => { if (!proExportLock.current) { setViewId(null); setDedicatedBatchWorkspace(true); setProBatchMode(true); setWorkspace("library"); } }}>
              <List size={19} aria-hidden="true" /><span>{proText.batchTools}</span></button>
          </>}
          {linuxQuarantine && (
              <button type="button" className="snapvere-home-nav-button"
                aria-label={recoveryText.restore} title={recoveryText.restore}
                disabled={restoreBusy || proExportBusy}
                onClick={async () => {
                  if (restoreLock.current || proExportLock.current) return;
                  restoreLock.current = true;
                  setRestoreBusy(true);
                  try {
                    if (await ipc.restoreLatestQuarantinedCapture()) {
                      await load();
                      setToast(recoveryText.restored);
                    } else {
                      setToast(recoveryText.noChange);
                    }
                  } catch (error) {
                    console.error("Quarantine recovery failed", error);
                    setToast(recoveryText.failed);
                  } finally {
                    restoreLock.current = false;
                    setRestoreBusy(false);
                  }
                }}>
                <Undo2 size={19} aria-hidden="true" /><span>{recoveryText.restore}</span>
              </button>
            )}
          <div className="snapvere-home-nav-divider" />
          <button type="button" className="snapvere-home-nav-button" aria-label={t("Settings")} title={t("Settings")} aria-current={workspace === "settings" ? "page" : undefined}
            onClick={() => void openSettings()}><SettingsIcon size={19} aria-hidden="true" /><span>{t("Settings")}</span></button>
          <button type="button" className="snapvere-home-nav-button snapvere-home-nav-collapse"
            aria-label={collapseLabel} title={collapseLabel} aria-expanded={!compactNavigation}
            onClick={() => setCompactNavigation(value => !value)}>
            {compactNavigation ? <PanelLeftOpen size={19} aria-hidden="true" /> : <PanelLeftClose size={19} aria-hidden="true" />}
            <span>{collapseLabel}</span>
          </button>
        </nav>
        <main className="snapvere-home-content" ref={workspaceContent}>
      {STUDIO_ENABLED && cloudVisited && <dialog ref={accountDialog}
        className="snapvere-account-dialog" data-auth-entry={accountEntry} data-inline={cloudConnected} role={cloudConnected ? "region" : undefined} aria-label={dialogTitle}
        onCancel={event => { event.preventDefault(); closeCloud(); }}
        onKeyDown={event => {
          if (cloudConnected || event.key !== "Tab") return;
          const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
            'button, input, select, textarea, a[href], summary, [tabindex]'
          )).filter(el => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0);
          const first = controls[0], last = controls[controls.length - 1];
          if (event.shiftKey && document.activeElement === first && last) {
            event.preventDefault(); last.focus();
          } else if (!event.shiftKey && document.activeElement === last && first) {
            event.preventDefault(); first.focus();
          }
        }}>
        <header className="snapvere-account-dialog-header">
          {!cloudConnected && <div className="snapvere-dialog-identity"><BrandMark className="snapvere-app-logo" /><div className="snapvere-dialog-wordmark"><span className="snapvere-app-wordmark">SNAPVERE</span><span className="snapvere-app-tagline">{t("Capture. Edit. Done.")}</span></div></div>}
          {!accountEntry && <h2>{dialogTitle}</h2>}
          <button type="button" className="snapvere-btn-secondary snapvere-account-dialog-close"
            aria-label={t("Close")} onClick={closeCloud}><X size={18} aria-hidden="true" /></button>
        </header>
        <Suspense fallback={<p role="status">{t("Updating…")}</p>}>
          <CloudLibraryPanel open={cloudVisible} mode={cloudMode} onModeChange={setCloudMode} onConnectedChange={handleCloudConnected} onOperationChange={setCloudOperationRunning}
            language={language} disabled={loading || proExportBusy} items={items} />
        </Suspense>
      </dialog>}
      {STUDIO_ENABLED && workspace === "profiles" && <div className="snapvere-home-panel snapvere-home-profiles"><HomeRecordingProfiles /></div>}
      {workspace === "settings" && <div className="snapvere-home-panel snapvere-home-settings">
        <Suspense fallback={<p role="status">{t("Loading…")}</p>}>
          <EmbeddedSettings key={settingsRevision} embeddedTab={settingsTab} />
        </Suspense>
      </div>}
      <header hidden={workspace !== "studio" || viewId !== null} className={`snapvere-workspace-header shrink-0 px-5 pb-5 pt-5 ${STUDIO_ENABLED ? "snapvere-pro-header" : ""}`}>
        <h1 className="sr-only">{t("Capture")}</h1>
        <div className="snapvere-capture-intro">
          <p className="snapvere-section-eyebrow">{t("Capture")}</p>
          <h2>{quickText.start}</h2>
          <p>{quickText.intro}</p>
        </div>
        <div role="group" aria-label={t("Capture actions")} className="snapvere-workspace-actions">
          <button
            type="button"
            aria-label={t("Capture region")}
            disabled={captureBusy}
            onClick={captureRegion}
            className="snapvere-action-card snapvere-action-card--primary"
          >
            <span className="snapvere-action-icon"><Crop size={21} aria-hidden="true" /></span>
            <span className="snapvere-action-copy">
              <strong>{t("Capture region")}</strong>
              <small>{t("Choose exactly what to show")}</small>
            </span>
            <ArrowUpRight className="snapvere-action-arrow" size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t("Record screen")}
            disabled={captureBusy}
            onClick={recordArea}
            className="snapvere-action-card"
          >
            <span className="snapvere-action-icon"><Video size={21} aria-hidden="true" /></span>
            <span className="snapvere-action-copy">
              <strong>{t("Record screen")}</strong>
              <small>{t("Capture motion and audio")}</small>
            </span>
            <ArrowUpRight className="snapvere-action-arrow" size={17} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t("Full screen")}
            disabled={captureBusy}
            onClick={() => void captureFull()}
            className="snapvere-action-card"
          >
            <span className="snapvere-action-icon"><Monitor size={21} aria-hidden="true" /></span>
            <span className="snapvere-action-copy">
              <strong>{captureBusy ? t("Capturing…") : t("Full screen")}</strong>
              <small>{t("Save the entire display")}</small>
            </span>
            <ArrowUpRight className="snapvere-action-arrow" size={17} aria-hidden="true" />
          </button>
        </div>
        <details className="snapvere-quick-options" onToggle={event => { if (event.currentTarget.open) void refreshCaptureDestination(); }}>
          <summary>{quickText.title}</summary>
          <div className="snapvere-quick-options-grid">
            <label>
              <span>{quickText.format}</span>
              <select aria-label={quickText.format} value={quickFormat}
                disabled={captureBusy || captureMonitors.length > 0}
                onChange={event => { if (isQuickCaptureFormat(event.target.value)) setQuickFormat(event.target.value); }}>
                <option value="default">{quickText.defaultFormat}</option>
                {QUICK_IMAGE_FORMATS.map(({value, label}) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <div className="snapvere-quick-destination">
              <span>{quickText.location}</span>
              <button type="button" className="snapvere-btn-secondary" disabled={captureBusy}
                aria-label={quickText.location} title={captureDestination ?? quickText.location}
                onClick={() => void openSettings("save")}>
                <FolderOpen size={18} aria-hidden="true" />
                <span className="snapvere-quick-destination-path" dir="auto">{captureDestination ?? quickText.location}</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </button>
            </div>
            <div className="snapvere-quick-cursor">
              <label className="snapvere-quick-cursor-toggle">
                <span>{quickText.screenshotCursor}</span>
                <input type="checkbox" role="switch" aria-label={quickText.screenshotCursor}
                  checked={screenshotCursor === true} disabled={screenshotCursor === null || cursorSaving || captureBusy}
                  onChange={event => void changeScreenshotCursor(event.target.checked)} />
              </label>
              <small>{quickText.cursorScope}</small>
              <button type="button" className="snapvere-btn-secondary" disabled={captureBusy}
                onClick={() => void openSettings("recording")}>{quickText.cursor}</button>
            </div>
            <label>
              <span>{quickText.countdown}</span>
              <select id="fullscreen-capture-mode" aria-label={scheduleText.label} value={captureSchedule}
                disabled={captureBusy || captureMonitors.length > 0}
                onChange={event => { if (isCaptureSchedule(event.target.value)) setCaptureSchedule(event.target.value); }}>
                <option value="single">{scheduleText.single}</option>
                <option value="delayed">{scheduleText.delayed}</option>
                <option value="delayed5">{scheduleText.delayed5}</option>
                <option value="burst">{scheduleText.burst}</option>
              </select>
            </label>
          </div>
        </details>
        <div className="snapvere-window-capture-actions mt-2 flex flex-wrap items-center gap-2">
          <button type="button" disabled={captureBusy} onClick={() => void chooseCaptureWindow()}
            className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-50">{windowText.selected}</button>
          <button type="button" disabled={captureBusy} onClick={() => void captureSelectedWindow(null)}
            className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-50">{windowText.active}</button>
        </div>
        {captureWindows.length > 0 && (
          <div role="group" aria-label={windowText.selected} className="mt-2 flex max-h-48 flex-col gap-1 overflow-auto rounded-xl border border-border p-2">
            {captureWindows.map(candidate => (
              <button key={candidate.id} type="button" disabled={captureBusy}
                onClick={() => void captureSelectedWindow(candidate)}
                className="snapvere-btn-secondary truncate rounded-lg px-3 py-2 text-left text-sm">
                {candidate.title} · {candidate.width}×{candidate.height}
              </button>
            ))}
            <button type="button" onClick={() => setCaptureWindows([])} className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm">{t("Cancel")}</button>
          </div>
        )}
        {captureMonitors.length > 0 && (
          <div role="group" aria-label={t("Full screen")} className="mt-2 flex flex-wrap items-center gap-2 rounded-xl border border-border p-2">
            {captureMonitors.length <= 16 && <button type="button" disabled={captureBusy}
              onClick={() => void captureFull(undefined, captureMonitors.map(monitor => monitor.id), captureMonitors)}
              className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-50">
              {allDisplaysCopy[language]}
            </button>}
            {availableDesktop && <button type="button" disabled={captureBusy}
              onClick={() => setDesktopDraft(regionDraft(availableDesktop))}
              className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-50">
              {desktopText.label}
            </button>}
            {captureMonitors.map(monitor => (
              <button key={monitor.id} type="button" disabled={captureBusy}
                onClick={() => void captureFull(monitor.id, undefined, [monitor])}
                className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm disabled:opacity-50">
                {monitor.name} · {monitor.width}×{monitor.height}
              </button>
            ))}
            {desktopDraft && <div role="group" aria-label={desktopText.label} className="w-full rounded-lg border border-border p-3">
              <p className="text-xs text-muted">{desktopText.units} · {desktopText.invalid}</p>
              {availableDesktop && <DesktopRegionMap bounds={availableDesktop} monitors={captureMonitors}
                selection={desktopSelection} label={desktopText.label} instruction={desktopText.drag}
                disabled={captureBusy} onSelect={rect => setDesktopDraft(regionDraft(rect))} />}
              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {(["x", "y", "width", "height"] as const).map(key => (
                  <label key={key} className="flex min-w-0 flex-col gap-1 text-xs">
                    {key === "width" ? "W" : key === "height" ? "H" : key.toUpperCase()} (px)
                    <input type="number" step={1} value={desktopDraft[key]} disabled={captureBusy}
                      onChange={event => {
                        const value = event.target.value;
                        setDesktopDraft(previous => previous ? { ...previous, [key]: value } : null);
                      }}
                      className="min-w-0 rounded-md border border-border bg-elevated px-2 py-1" />
                  </label>
                ))}
              </div>
              <button type="button" disabled={!desktopSelection || captureBusy}
                onClick={() => { if (desktopSelection) void captureDesktopArea(desktopSelection); }}
                className="snapvere-btn-secondary mt-2 rounded-lg px-3 py-2 text-sm disabled:opacity-50">
                {desktopText.capture}
              </button>
            </div>}
            <button type="button" onClick={() => { setCaptureMonitors([]); setDesktopDraft(null); }} className="snapvere-btn-secondary rounded-lg px-3 py-2 text-sm">
              {t("Cancel")}
            </button>
          </div>
        )}
      </header>

      {STUDIO_ENABLED && (
        <div className="snapvere-home-panel" hidden={workspace !== "smart"}>
          <ProSavedWorkspace expanded={workspace === "smart"} language={language} kind="collection" entries={collections} disabled={loading || proExportBusy || !collectionsReady}
            unavailable={collectionsError}
            saveDisabled={filter.startsWith("collection:")}
            onSave={async (name, rule) => {
              const selection = rule === undefined ? activeSelection.snapshot() : { query: "", filter: rule };
              if (selection.filter !== "all" && selection.filter !== "images" && selection.filter !== "videos" && selection.filter !== "favorites") throw new Error("Unsupported smart filter");
              setCollections(await ipc.saveSmartCollection({ name: name.trim(), query: selection.query, filter: selection.filter }));
            }}
            onApply={applyCollection}
            onDelete={async name => setCollections(await ipc.removeSmartCollection(name))} />
        </div>
      )}
      {STUDIO_ENABLED && <div className="snapvere-home-panel" hidden={workspace !== "manual"}>
        <ManualCollections expanded={workspace === "manual"} language={language} activeFilter={filter} disabled={loading || proExportBusy}
          selected={proBatchMode ? [...proSelected] : []}
          onApply={id => applyCollection({ query: "", filter: id ? `collection:${id}` : "all" })}
          onChanged={load} />
      </div>}
      {STUDIO_ENABLED && <div className="snapvere-home-panel" hidden={workspace !== "index"}>
        <LibraryIndexPanel expanded={workspace === "index"} language={language} disabled={loading || proExportBusy} />
      </div>}
      {STUDIO_ENABLED && <div className="snapvere-home-panel" hidden={workspace !== "recovery"}>
        <MoveRecoveryPanel expanded={workspace === "recovery"} language={language} disabled={loading || proExportBusy} />
      </div>}

      <div className="snapvere-home-gallery" data-library={workspace === "library"} data-dedicated-batch={workspace === "library" && proBatchMode && dedicatedBatchWorkspace} hidden={(workspace !== "studio" && workspace !== "library") || viewId !== null}>
      <section className="snapvere-gallery-controls shrink-0 px-5 py-4" aria-label={t("Gallery controls")}>
        <div className="snapvere-gallery-overview">
          <p className="snapvere-section-eyebrow">{t("Library")}</p>
          <h2 className="snapvere-gallery-title">{t("Your captures")}</h2>
          <p className="snapvere-gallery-count" aria-live="polite">
            {loading ? t("Updating…") : `${visible.length}${hasMore ? "+" : ""} ${t(visible.length === 1 ? "item loaded" : "items loaded")}`}
          </p>
        </div>
        <div className="snapvere-gallery-tools">
          <div className="snapvere-gallery-search relative">
            <Search size={16} aria-hidden="true" className="absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
            <input
              ref={searchInput}
              type="search"
              aria-keyshortcuts="Control+F Meta+F"
              value={query}
              onChange={(e) => {
                // Invalidate synchronously, before the 200 ms query debounce.
                galleryRequest.current += 1;
                invalidatePaging();
                loadedItems.current = [];
                activeSelection.setQuery(e.target.value);
                setQuery(e.target.value);
                setGalleryError(false);
                setItems([]);
                setLoading(true);
                setHasMore(false);
                pageCursor.current = undefined;
              }}
              placeholder={t("Search names and tags…")}
              maxLength={128}
              aria-label={t("Search names and tags…")}
              className="w-full rounded-full bg-elevated/80 py-2.5 pl-10 pr-4 text-sm outline-none ring-1 ring-white/10 transition focus:ring-2 focus:ring-accent"
            />
          </div>
          <div role="group" aria-label={t("Filter gallery")} className="snapvere-gallery-filters">
            {(["all", "images", "videos", "favorites"] as Filter[]).map((f) => (
              <button
                key={f}
                type="button"
                onClick={() => {
                  if (activeSelection.snapshot().filter === f) return;
                  galleryRequest.current += 1;
                  invalidatePaging();
                  loadedItems.current = [];
                  activeSelection.setFilter(f);
                  setFilter(f);
                  setGalleryError(false);
                  setItems([]);
                  setLoading(true);
                  setHasMore(false);
                  pageCursor.current = undefined;
                }}
                aria-pressed={filter === f}
                className={`snapvere-gallery-filter ${filter === f ? "is-active" : ""}`}
              >
                {f === "favorites" ? galleryText.favorites : t(f === "all" ? "All" : f === "images" ? "Images" : "Videos")}
              </button>
            ))}
          </div>
          <div className="snapvere-gallery-actions">
            {!(workspace === "library" && proBatchMode && dedicatedBatchWorkspace) && <button type="button" onClick={() => void importFromFile()} disabled={captureBusy || dropBusy}
              aria-label={importText.action} title={importText.action}
              className="snapvere-btn-secondary snapvere-library-import inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm disabled:opacity-50">
              <FolderOpen size={16} aria-hidden="true" />
              <span>{importText.action}</span>
            </button>}
            <select value={order} aria-label={galleryText.sort} title={galleryText.sort}
              disabled={proExportBusy} className="snapvere-btn-secondary max-w-full rounded-full px-3 py-2 text-sm"
              onChange={event => { if (isGalleryOrder(event.target.value)) changeOrder(event.target.value); }}>
              {GALLERY_ORDERS.map(value => <option key={value} value={value}>{galleryText[value]}</option>)}
            </select>
            <div className="snapvere-gallery-filters" role="group" aria-label={galleryText.layout}>
              <button type="button" className={`snapvere-gallery-filter ${layout === "grid" ? "is-active" : ""}`}
                aria-label={galleryText.grid} title={galleryText.grid} aria-pressed={layout === "grid"} onClick={() => changeLayout("grid")}>
                <LayoutGrid size={16} aria-hidden="true" />
              </button>
              <button type="button" className={`snapvere-gallery-filter ${layout === "list" ? "is-active" : ""}`}
                aria-label={galleryText.list} title={galleryText.list} aria-pressed={layout === "list"} onClick={() => changeLayout("list")}>
                <List size={16} aria-hidden="true" />
              </button>
              <button type="button" className={`snapvere-gallery-filter ${layout === "details" ? "is-active" : ""}`}
                aria-label={galleryText.details} title={galleryText.details} aria-pressed={layout === "details"} onClick={() => changeLayout("details")}>
                <FileText size={16} aria-hidden="true" />
              </button>
            </div>
            {STUDIO_ENABLED && (
              <button type="button"
                onClick={() => { if (!proExportLock.current) { setDedicatedBatchWorkspace(false); setProBatchMode((prev) => !prev); setProSelected(new Set()); setProExportReport(null); } }}
                disabled={proExportBusy}
                aria-pressed={proBatchMode}
                className="snapvere-btn-secondary inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm"
              >
                {proBatchMode ? proText.done : proText.select}
              </button>
            )}
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              aria-label={galleryText.refresh}
              aria-keyshortcuts="F5"
              title={galleryText.refresh}
              className="snapvere-btn-secondary inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm disabled:opacity-50 focus-visible:ring-2 focus-visible:ring-accent"
            >
              <RefreshCw size={16} aria-hidden="true" />
            </button>
            {!(workspace === "library" && proBatchMode && dedicatedBatchWorkspace) && <button
              type="button"
              onClick={() => void openCaptureFolder()}
              aria-label={t("Open capture folder")}
              title={t("Open capture folder")}
              className="snapvere-btn-secondary inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm"
            >
              <FolderOpen size={16} aria-hidden="true" />
              <span>{t("Open capture folder")}</span>
            </button>}
            <button
              type="button"
              onClick={() => void importFromClipboard()}
              disabled={captureBusy}
              aria-label={clipboardText.action}
              title={clipboardText.action}
              className="snapvere-btn-secondary inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm disabled:opacity-50"
            >
              <ClipboardPaste size={16} aria-hidden="true" />
              <span>{clipboardText.action}</span>
            </button>
            <span role="status" className="text-xs text-muted">{dropBusy ? dragText.importing : dragText.drop}</span>
          </div>
        </div>
      </section>

      {STUDIO_ENABLED && proInsights && visible.length > 0 && !proBatchMode && (
        <section className="snapvere-pro-insights mx-5 mb-3" aria-label={proText.insightsTitle}>
          <span className="snapvere-pro-insights-title">{proText.insightsTitle}</span>
          <span>{proText.insightsImages}: <strong>{proInsights.images}</strong></span>
          <span>{proText.insightsVideos}: <strong>{proInsights.recordings}</strong></span>
          <span>{proText.insightsTagged}: <strong>{proInsights.tagged}</strong></span>
          <span>{proText.insightsSize}: <strong>{formatMediaSize(proInsights.sizeBytes, language)}</strong></span>
        </section>
      )}
      {STUDIO_ENABLED && proBatchMode && proBatchSummary && (
        <section className="snapvere-batch-workspace mx-5 mb-3" data-compact-library={workspace === "library" && !dedicatedBatchWorkspace} data-dedicated-batch={workspace === "library" && dedicatedBatchWorkspace} aria-label={proText.batchTools}>
          <h2>{proText.batchTools}</h2>
          {dedicatedBatchWorkspace && workspace === "library" && <p className="snapvere-batch-intro">{batchWorkspaceCopy.intro}</p>}
          <div className="snapvere-batch-columns">
          <section className="snapvere-batch-panel" aria-label={batchWorkspaceCopy.scope}>
            <h3>{dedicatedBatchWorkspace && workspace === "library" && <span aria-hidden="true">1. </span>}{batchWorkspaceCopy.scope}</h3>
            {dedicatedBatchWorkspace && workspace === "library" && <div className="snapvere-batch-import-actions">
              <button type="button" onClick={() => void importFromFile()} disabled={captureBusy || dropBusy}
              aria-label={importText.action} title={importText.action}
              className="snapvere-btn-secondary snapvere-library-import inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm disabled:opacity-50">
              <FolderOpen size={16} aria-hidden="true" />
              <span>{importText.action}</span>
            </button>
              <button
              type="button"
              onClick={() => void openCaptureFolder()}
              aria-label={t("Open capture folder")}
              title={t("Open capture folder")}
              className="snapvere-btn-secondary inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm"
            >
              <FolderOpen size={16} aria-hidden="true" />
              <span>{t("Open capture folder")}</span>
            </button>
            </div>}
            {visible.length === 0 && !loading && !galleryError && <div className="snapvere-batch-empty">
              <FolderOpen size={42} aria-hidden="true" />
              <strong>{batchWorkspaceCopy.empty}</strong><p>{batchWorkspaceCopy.emptyHint}</p>
            </div>}
            <div className="snapvere-batch-controls">
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "all"))}>{proText.selectLoaded}</button>
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "images"))}>{proText.imagesOnly}</button>
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "videos"))}>{proText.videosOnly}</button>
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "recent"))}>{proText.recent}</button>
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "tagged"))}>{proText.tagged}</button>
          <select value="" aria-label={proText.advancedSelection}
            className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || loading || visible.length === 0}
            onChange={(event) => {
              const action = event.target.value;
              if (proExportLock.current) return;
              if (action === "week" || action === "large" || action === "untagged") {
                setProSelected(current => selectProBatch(current, visible, action));
              }
            }}>
            <option value="">{proText.advancedSelection}</option>
            <option value="week">{proText.lastWeek}</option>
            <option value="large">{proText.largeFiles}</option>
            <option value="untagged">{proText.untagged}</option>
          </select>
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || visible.length === 0}
            onClick={() => setProSelected(current => selectProBatch(current, visible, "invert"))}>{proText.invert}</button>
          {proBatchSummary.hidden > 0 && (
            <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
              disabled={proExportBusy || loading || galleryError}
              onClick={() => setProSelected(current => retainLoadedProSelection(current, visible))}>{proText.keepLoaded}</button>
          )}
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
            disabled={proExportBusy || proSelected.size === 0}
            onClick={() => setProSelected(new Set())}>{proText.clear}</button>
            </div>
          </section>
          <section className="snapvere-batch-panel" aria-label={batchWorkspaceCopy.actions}>
            <h3>{dedicatedBatchWorkspace && workspace === "library" && <span aria-hidden="true">2. </span>}{batchWorkspaceCopy.actions}</h3>
            <div className="snapvere-batch-controls">
          <BatchMetadataActions language={language} disabled={proExportBusy || !proSelected.size}
            onChange={changeBatchTag} onDuplicate={() => runBatchFileOperation("duplicate")}
            onMove={nativeFileOperations ? () => runBatchFileOperation("move") : undefined}
            onDelete={() => runBatchFileOperation("delete")} onCancel={cancelFileBatch} />
          <button type="button" disabled={proExportBusy || proSelected.size !== 2}
            onClick={() => void joinScrollSelection()} title={scrollText.hint}
            className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm disabled:opacity-50">
            {scrollText.join}
          </button>
          <span className="text-xs text-muted">{scrollText.hint}</span>
          <label className="flex flex-wrap items-center gap-2 text-sm">
            {proText.exportPreset}
            <select value={proExportPreset} disabled={proExportBusy}
              className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
              onChange={(event) => {
                const value = event.target.value;
                if (proExportLock.current) return;
                if (isProExportPreset(value)) {
                  setProExportPreset(value);
                  writeProExportPreset(value);
                }
              }}>
              <option value="original">{proText.originalPreset}</option>
              <option value="png">{proText.pngPreset}</option>
              <option value="png1280">{proText.png1280Preset}</option>
              <option value="png1920">{proText.png1920Preset}</option>
              <option value="png3840">{proText.png3840Preset}</option>
              <option value="webp">{proText.webpPreset}</option>
              <option value="webp1280">{proText.webp1280Preset}</option>
              <option value="webp1920">{proText.webp1920Preset}</option>
            </select>
          </label>
          <ProSavedWorkspace language={language} kind="export" entries={exportProfiles} disabled={proExportBusy}
            onSave={name => setExportProfiles(saveExportProfile(name, proExportPreset))}
            onApply={entry => { if (!proExportLock.current) { setProExportPreset(entry.preset); writeProExportPreset(entry.preset); } }}
            onDelete={name => setExportProfiles(deleteExportProfile(name))} />
          {proExportPreset !== "original" && (
            <p className="basis-full text-xs text-muted">{proText.imagePresetHelp}</p>
          )}
          {incompatibleCount > 0 && (
            <div className="basis-full flex flex-wrap items-center gap-2 rounded-lg border border-border px-3 py-2">
              <span role="status" className="text-sm">{proText.incompatibleImages}: {incompatibleCount}</span>
              <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm"
                disabled={proExportBusy || loading || galleryError}
                onClick={() => {
                  if (!proExportLock.current) setProSelected(current => removeIncompatibleProImages(current, visible));
                }}>{proText.removeIncompatible}</button>
            </div>
          )}
            </div>
          </section>
          <section className="snapvere-batch-panel snapvere-batch-summary" aria-label={batchWorkspaceCopy.summary}>
            <h3>{dedicatedBatchWorkspace && workspace === "library" && <span aria-hidden="true">3. </span>}{batchWorkspaceCopy.summary}</h3>
            <div className="snapvere-batch-count" aria-live="polite">
              <strong>{proText.count(proSelected.size)}</strong>
              <span className="text-muted">{proText.loadedSelectionSize}: {formatMediaSize(proBatchSummary.sizeBytes, language)}</span>
              {proBatchSummary.hidden > 0 && <span>{proText.hiddenSelection}: {proBatchSummary.hidden}</span>}
            </div>
          {proExportReport && (
            <details className="basis-full rounded-lg border border-border px-3 py-2">
              <summary className="cursor-pointer">
                {proText.exported(proExportReport.items.filter(item => item.succeeded).length)}
                {" · "}{proExportReport.items.filter(item => item.succeeded).length}/{proExportReport.items.length}
                {proExportReport.items.some(item => !item.succeeded) && ` · ${proText.failed}`}
              </summary>
              <ul className="mt-2 max-h-32 overflow-y-auto text-xs">
                {proExportReport.items.map(item => (
                  <li key={item.id} className="break-all">
                    <span aria-label={item.succeeded ? proText.exported(1) : proText.failed}>{item.succeeded ? "✓" : "×"}</span>
                    {" "}{items.find(shot => shot.id === item.id)?.name ?? item.id}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <button type="button" className="snapvere-btn-secondary rounded-full px-3 py-2 text-sm font-semibold"
            disabled={proExportBusy || proSelected.size === 0 || incompatibleCount > 0}
            onClick={() => void exportProSelection()}>
            {proExportBusy ? proText.exporting : proText.export}
          </button>
          </section>
          </div>
        </section>
      )}
      {/* Keep older results visible after a failed refresh, but clearly label
          them as stale and provide an explicit retry action. */}
      {galleryError && visible.length > 0 && (
        <div role="alert" className="mx-5 mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-elevated/85 px-4 py-3 text-sm">
          <span>{t("Could not load the gallery")}</span>
          <button
            type="button"
            onClick={() => void load()}
            className="snapvere-btn-secondary rounded-full px-4 py-2 text-sm font-medium focus-visible:ring-2 focus-visible:ring-accent"
          >
            {galleryText.retry}
          </button>
        </div>
      )}
      {/* galerija */}
      <div className="snapvere-manager-content min-h-0 flex-1 px-5 pb-5" data-batch-empty={workspace === "library" && dedicatedBatchWorkspace && proBatchMode && !loading && !galleryError && visible.length === 0 && !hasMore && !hiddenRecent}>
        <div className="snapvere-recent-heading">
          <h2>{quickText.recent}</h2>
          <button type="button" className="snapvere-btn-secondary" disabled={proExportBusy}
            onClick={() => { if (!proExportLock.current) { setDedicatedBatchWorkspace(false); setWorkspace("library"); } }}>
            {quickText.library}<ArrowUpRight size={17} aria-hidden="true" />
          </button>
        </div>
        {hiddenRecent && (
          <section className="snapvere-recent-media" aria-label={galleryText.recentSaved}>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-muted">{galleryText.recentSaved}</p>
              <p className="truncate text-sm font-medium" title={hiddenRecent.name}>{hiddenRecent.name}</p>
              <p className="text-xs text-muted">{galleryText.outsideFilter}</p>
            </div>
            <button type="button" disabled={proExportBusy} onClick={() => { applyCollection({ query: "", filter: "all" }); changeOrder("newest"); }}
              className="snapvere-btn-secondary shrink-0 rounded-full px-3 py-2 text-sm">{galleryText.showAll}</button>
          </section>
        )}
        {loading && items.length === 0 ? (
          <div className="grid h-full place-items-center text-muted">{t("Loading…")}</div>
        ) : galleryError && visible.length === 0 ? (
          <div role="alert" className="grid h-full place-items-center text-center">
            <div className="max-w-sm">
              <p className="mb-4 text-sm text-muted">{t("Could not load the gallery")}</p>
              <button
                type="button"
                onClick={() => void load()}
                className="snapvere-btn-secondary rounded-full px-5 py-2.5 text-sm font-semibold focus-visible:ring-2 focus-visible:ring-accent"
              >
                {galleryText.retry}
              </button>
            </div>
          </div>
        ) : visible.length === 0 ? (
          <EmptyGallery onCapture={captureRegion} onRecord={recordArea} onFull={() => void captureFull()}
            hasQuery={!!query.trim() || filter !== "all"} disabled={captureBusy} />
        ) : (
          <div className={layout === "grid" ? "snapvere-manager-grid" : "snapvere-manager-list"}>
            {visible.map((s) => (
              <CaptureCard
                key={s.id}
                shot={s}
                layout={layout}
                nativeMp4={nativeMp4Preview}
                onOpen={() => openViewer(s.id)}
                onOpenMenu={() => setMediaActions(s)}
                onDragOut={nativeFileOperations && !proExportBusy && !dropBusy ? async () => {
                  try {
                    const ids = proBatchMode && proSelected.has(s.id) ? [...proSelected] : [s.id];
                    await ipc.dragGalleryMedia(ids);
                  } catch { setToast(dragText.failed); }
                } : undefined}
                onFavorite={async favorite => {
                  try { await ipc.setMediaFavorite(s.id, favorite); await load(); }
                  catch { setToast(galleryText.favoriteFailed); }
                }}
                selected={proSelected.has(s.id)}
                onToggleSelect={STUDIO_ENABLED && proBatchMode && !proExportBusy ? () => toggleProItem(s.id) : undefined}
                selectLabel={proText.select}
              />
            ))}
          </div>
        )}
        {hasMore && (
          <div className="flex justify-center pt-5">
            <button
              type="button"
              onClick={() => void loadMore()}
              disabled={loadingMore || loading}
              aria-label={t("Load more captures")}
              className="snapvere-btn-secondary rounded-full px-5 py-2.5 text-sm font-semibold transition hover:bg-elevated disabled:opacity-60"
            >
              {loadingMore ? t("Loading…") : t("Load more captures")}
            </button>
          </div>
        )}
      </div>
      </div>
      {viewId && (workspace === "studio" || workspace === "library") && (
        <Viewer
          items={visible}
          id={viewId}
          onNavigate={setViewId}
          onClose={closeViewer}
          onDelete={onDelete}
          onToast={setToast}
        />
      )}
      </main>
      </div>

      <UpdateNotice mode="home" onAction={() => openSettings("about")} raised={toast !== null} />

      {mediaActions && <MediaActionsDialog
        shot={mediaActions}
        nativeFileOperations={nativeFileOperations}
        onClose={() => setMediaActions(null)}
        onOpen={() => { setMediaActions(null); openViewer(mediaActions.id); }}
        onReveal={() => { setMediaActions(null); void reveal(mediaActions); }}
        onCopyPath={() => { setMediaActions(null); void copyPath(mediaActions); }}
        onShare={() => { setMediaActions(null); setShareCapture(mediaActions); }}
        onDelete={() => { setMediaActions(null); void onDelete(mediaActions); }}
        onChanged={(shot, duplicate) => {
          if (duplicate) noteSaved(shot);
          else setRecentSaved(previous => previous?.id === shot.id ? shot : previous);
          setMediaActions(null);
          void load();
        }}
      />}
      {shareCapture && <ShareCaptureDialog shot={shareCapture} language={language} onClose={() => setShareCapture(null)} />}

      {dropHover && <div role="status" aria-label={dragText.drop}
        className="pointer-events-none fixed inset-3 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-black/55">
        <div className="rounded-xl border border-accent bg-elevated px-6 py-5 text-center shadow-card">
          <FolderOpen size={28} aria-hidden="true" className="mx-auto mb-2 text-accent" />
          <p className="text-base font-semibold">{dragText.drop}</p>
        </div>
      </div>}
      {toast && <BrandToast message={toast} />}
    </WindowFrame>
  );
}
