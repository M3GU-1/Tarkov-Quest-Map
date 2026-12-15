import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { X } from "lucide-react";
import type {
  LocationTrackerSettings,
  OverlaySettings,
  PlayerLocation,
  TarkovDataset,
  TarkovTask,
  UserState,
  WatcherStatus,
} from "./types/tarkov";
import { loadTarkovDataset } from "./lib/dataLoader";
import {
  DEFAULT_USER_STATE,
  isTauriRuntime,
  loadUserState,
  saveUserState,
} from "./lib/persistence";
import { parseTarkovScreenshotFilename } from "./lib/screenshotParser";
import { TopNav } from "./components/TopNav";
import { ActiveQuestBar } from "./components/ActiveQuestBar";
import { MapSelectorGrid } from "./components/MapSelectorGrid";
import { MapSidebar, type FocusRequest } from "./components/MapSidebar";
import { MapViewer } from "./components/MapViewer";
import { InteriorCutawayModal } from "./components/InteriorCutawayModal";
import { SettingsModal } from "./components/SettingsModal";

interface BrowserFileEntry {
  kind: string;
  name: string;
  getFile?: () => Promise<File>;
}

interface BrowserDirectoryHandle {
  name: string;
  values: () => AsyncIterable<BrowserFileEntry>;
}

export default function App() {
  const [dataset, setDataset] = useState<TarkovDataset | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [userState, setUserState] = useState<UserState>(DEFAULT_USER_STATE);
  const [stateLoaded, setStateLoaded] = useState(false);

  const [selectedMapKey, setSelectedMapKey] = useState<string | null>(null);
  const [questDrawerOpen, setQuestDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hiddenTaskIds, setHiddenTaskIds] = useState<Set<string>>(() => new Set());
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [cutawayModalState, setCutawayModalState] = useState<{
    open: boolean;
    refId?: string;
  }>({ open: false });

  const [playerLocation, setPlayerLocation] = useState<PlayerLocation | null>(null);
  const [playerTrail, setPlayerTrail] = useState<PlayerLocation[]>([]);
  const [playerLocationNonce, setPlayerLocationNonce] = useState(0);
  const [watcherStatus, setWatcherStatus] = useState<WatcherStatus | null>(null);
  const [watcherError, setWatcherError] = useState<string | null>(null);
  const [browserDirName, setBrowserDirName] = useState<string | null>(null);

  const focusNonceRef = useRef(0);
  const browserDirHandleRef = useRef<BrowserDirectoryHandle | null>(null);
  const browserSeenFilesRef = useRef<Set<string>>(new Set());

  const supportsBrowserDirPicker =
    typeof window !== "undefined" &&
    "showDirectoryPicker" in (window as unknown as Record<string, unknown>);

  useEffect(() => {
    let mounted = true;
    Promise.all([loadTarkovDataset(), loadUserState()])
      .then(([ds, st]) => {
        if (!mounted) return;
        setDataset(ds);
        setUserState(st);
        setStateLoaded(true);
      })
      .catch((err) => {
        if (!mounted) return;
        setLoadError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    if (!stateLoaded) return;
    void saveUserState(userState);
  }, [userState, stateLoaded]);

  const handleToggleQuest = useCallback((taskId: string) => {
    setUserState((prev) => {
      const exists = prev.activeQuestIds.includes(taskId);
      const nextIds = exists
        ? prev.activeQuestIds.filter((id) => id !== taskId)
        : [...prev.activeQuestIds, taskId];
      return { ...prev, activeQuestIds: nextIds };
    });
  }, []);

  const handleAddQuestIds = useCallback((taskIds: string[]) => {
    setUserState((prev) => {
      const set = new Set(prev.activeQuestIds);
      for (const id of taskIds) set.add(id);
      return { ...prev, activeQuestIds: Array.from(set) };
    });
  }, []);

  const handleClearQuests = useCallback(() => {
    setUserState((prev) => ({ ...prev, activeQuestIds: [] }));
    setHiddenTaskIds(new Set());
    setFocusedTaskId(null);
  }, []);

  const handleUpdateOverlays = useCallback((overlays: OverlaySettings) => {
    setUserState((prev) => ({ ...prev, overlays }));
  }, []);

  const handleUpdateLocationTracker = useCallback(
    (locationTracker: LocationTrackerSettings) => {
      setUserState((prev) => ({ ...prev, locationTracker }));
    },
    [],
  );

  const handleIncomingPlayerLocation = useCallback((loc: PlayerLocation) => {
    setPlayerLocation(loc);
    setPlayerTrail((prev) => {
      const last = prev[prev.length - 1];
      if (
        last &&
        last.filename === loc.filename &&
        Math.abs(last.x - loc.x) < 1e-3 &&
        Math.abs(last.y - loc.y) < 1e-3 &&
        Math.abs(last.z - loc.z) < 1e-3
      ) {
        return [...prev.slice(0, -1), loc];
      }
      return [...prev.slice(-11), loc];
    });
    setPlayerLocationNonce((n) => n + 1);
  }, []);

  const handleClearPlayerLocation = useCallback(() => {
    setPlayerLocation(null);
    setPlayerTrail([]);
  }, []);

  const handleFillDefaultScreenshotPath = useCallback(async (): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    try {
      const def = await invoke<string>("get_default_screenshot_dir");
      return def || null;
    } catch (err) {
      setWatcherError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, []);

  const handleScanLatestScreenshot = useCallback(
    async (overridePath?: string) => {
      const targetPath = (overridePath ?? userState.locationTracker.screenshotDir).trim();
      if (!isTauriRuntime()) return;
      try {
        setWatcherError(null);
        const latest = await invoke<PlayerLocation | null>("scan_latest_screenshot", {
          path: targetPath,
        });
        if (latest) {
          handleIncomingPlayerLocation(latest);
        } else {
          setWatcherError("해당 폴더에서 좌표가 포함된 타르코프 스크린샷을 찾지 못했습니다.");
        }
      } catch (err) {
        setWatcherError(err instanceof Error ? err.message : String(err));
      }
    },
    [userState.locationTracker.screenshotDir, handleIncomingPlayerLocation],
  );

  const handleConnectBrowserDir = useCallback(async () => {
    const picker = (
      window as unknown as {
        showDirectoryPicker?: () => Promise<BrowserDirectoryHandle>;
      }
    ).showDirectoryPicker;
    if (!picker) return;
    try {
      const handle = await picker();
      browserDirHandleRef.current = handle;
      const initialSeen = new Set<string>();
      let newest: { mtime: number; name: string; loc: PlayerLocation } | null = null;
      for await (const entry of handle.values()) {
        if (entry.kind !== "file") continue;
        initialSeen.add(entry.name);
        const quick = parseTarkovScreenshotFilename(entry.name);
        if (quick && entry.getFile) {
          const f = await entry.getFile();
          const parsed = parseTarkovScreenshotFilename(entry.name, f.lastModified || Date.now());
          if (parsed && (!newest || parsed.detectedAtMs > newest.mtime)) {
            newest = { mtime: parsed.detectedAtMs, name: entry.name, loc: parsed };
          }
        }
      }
      browserSeenFilesRef.current = initialSeen;
      setBrowserDirName(handle.name);
      setWatcherError(null);
      if (newest) {
        handleIncomingPlayerLocation(newest.loc);
      }
      setUserState((prev) => ({
        ...prev,
        locationTracker: {
          ...prev.locationTracker,
          enabled: true,
          screenshotDir: prev.locationTracker.screenshotDir || handle.name,
        },
      }));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setWatcherError(err instanceof Error ? err.message : String(err));
    }
  }, [handleIncomingPlayerLocation]);

  const handleDisconnectBrowserDir = useCallback(() => {
    browserDirHandleRef.current = null;
    browserSeenFilesRef.current = new Set();
    setBrowserDirName(null);
  }, []);

  // Tauri native screenshot folder event listener + watcher lifecycle
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlisten: UnlistenFn | null = null;
    let cancelled = false;

    listen<PlayerLocation>("player-location-updated", (event) => {
      if (!cancelled && event.payload) {
        handleIncomingPlayerLocation(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch((err) => {
        console.warn("Failed to listen player-location-updated:", err);
      });

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
    };
  }, [handleIncomingPlayerLocation]);

  useEffect(() => {
    if (!stateLoaded || !isTauriRuntime()) return;
    const { enabled, screenshotDir } = userState.locationTracker;

    if (!enabled || !screenshotDir.trim()) {
      void invoke<WatcherStatus>("stop_screenshot_watcher")
        .then((st) => {
          setWatcherStatus(st);
          setWatcherError(null);
        })
        .catch(() => {});
      return;
    }

    let cancelled = false;
    invoke<WatcherStatus>("start_screenshot_watcher", { path: screenshotDir.trim() })
      .then((st) => {
        if (cancelled) return;
        setWatcherStatus(st);
        setWatcherError(st.lastError ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setWatcherStatus(null);
        setWatcherError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [
    stateLoaded,
    userState.locationTracker.enabled,
    userState.locationTracker.screenshotDir,
  ]);

  // Optional Web Preview live polling when user explicitly linked a local folder handle
  useEffect(() => {
    if (isTauriRuntime() || !userState.locationTracker.enabled || !browserDirName) return;
    const timer = window.setInterval(() => {
      const handle = browserDirHandleRef.current;
      if (!handle) return;
      void (async () => {
        try {
          const currentNames = new Set<string>();
          const newLocs: PlayerLocation[] = [];
          for await (const entry of handle.values()) {
            if (entry.kind !== "file") continue;
            currentNames.add(entry.name);
            if (!browserSeenFilesRef.current.has(entry.name)) {
              const quick = parseTarkovScreenshotFilename(entry.name);
              if (quick) {
                if (entry.getFile) {
                  const f = await entry.getFile();
                  const parsed = parseTarkovScreenshotFilename(
                    entry.name,
                    f.lastModified || Date.now(),
                  );
                  if (parsed) newLocs.push(parsed);
                } else {
                  newLocs.push(quick);
                }
              }
            }
          }
          browserSeenFilesRef.current = currentNames;
          if (newLocs.length > 0) {
            newLocs.sort((a, b) => a.detectedAtMs - b.detectedAtMs);
            handleIncomingPlayerLocation(newLocs[newLocs.length - 1]);
          }
        } catch (err) {
          setWatcherError(err instanceof Error ? err.message : String(err));
        }
      })();
    }, 500);
    return () => window.clearInterval(timer);
  }, [userState.locationTracker.enabled, browserDirName, handleIncomingPlayerLocation]);

  const handleToggleTaskVisibility = useCallback((taskId: string) => {
    setHiddenTaskIds((prev) => {
      const next = new Set(prev);
      if (next.has(taskId)) next.delete(taskId);
      else next.add(taskId);
      return next;
    });
  }, []);

  const handleFocusLocation = useCallback((req: Omit<FocusRequest, "nonce">) => {
    focusNonceRef.current += 1;
    setFocusRequest({ ...req, nonce: focusNonceRef.current });
  }, []);

  const activeTasks = useMemo<TarkovTask[]>(() => {
    if (!dataset) return [];
    return userState.activeQuestIds
      .map((id) => dataset.tasksById[id])
      .filter((t): t is TarkovTask => Boolean(t));
  }, [dataset, userState.activeQuestIds]);

  const selectedMap = selectedMapKey && dataset ? dataset.mapsConfig[selectedMapKey] ?? null : null;

  const mapActiveTasks = useMemo<TarkovTask[]>(() => {
    if (!selectedMapKey) return [];
    return activeTasks.filter((t) => t.maps.includes(selectedMapKey));
  }, [activeTasks, selectedMapKey]);

  const selectedMapInterior = selectedMapKey && dataset ? dataset.interiors[selectedMapKey] : undefined;
  const selectedMapPoi = selectedMapKey && dataset ? dataset.mapsPoi[selectedMapKey] : undefined;

  if (loadError) {
    return (
      <div className="app-error">
        <h2 style={{ margin: 0, color: "#fca5a5" }}>데이터를 불러오지 못했습니다</h2>
        <p style={{ margin: 0, color: "var(--text-1)", maxWidth: 480 }}>{loadError}</p>
        <button
          type="button"
          className="hud-pill-btn accent"
          onClick={() => window.location.reload()}
        >
          다시 시도
        </button>
      </div>
    );
  }

  if (!dataset || !stateLoaded) {
    return (
      <div className="app-loading">
        <div className="spinner" />
        <div style={{ fontSize: 14, fontWeight: 700 }}>
          Tarkov 1.0+ 맵 &amp; 퀘스트 데이터 로딩 중...
        </div>
        <div style={{ fontSize: 12, color: "var(--text-1)" }}>
          506개 트레이더 퀘스트 · 13개 맵 · 실내 다층 도면 초기화
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <TopNav
        selectedMap={selectedMap}
        activeQuestCount={activeTasks.length}
        locationTrackingActive={
          userState.locationTracker.enabled &&
          (isTauriRuntime() ? Boolean(watcherStatus?.watching) : Boolean(browserDirName || userState.locationTracker.screenshotDir.trim()))
        }
        hasPlayerLocation={Boolean(playerLocation)}
        onBackToSelector={() => {
          setSelectedMapKey(null);
          setFocusedTaskId(null);
          setFocusRequest(null);
          setCutawayModalState({ open: false });
        }}
        onOpenQuestDrawer={() => setQuestDrawerOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {!selectedMap ? (
        <main className="selector-page">
          <div className="selector-inner">
            <ActiveQuestBar
              tasks={dataset.tasks}
              tasksById={dataset.tasksById}
              traders={dataset.traders}
              mapsConfig={dataset.mapsConfig}
              activeQuestIds={userState.activeQuestIds}
              onToggleQuest={handleToggleQuest}
              onAddQuestIds={handleAddQuestIds}
              onClearQuests={handleClearQuests}
            />

            <MapSelectorGrid
              canonicalMaps={dataset.canonicalMaps}
              interiors={dataset.interiors}
              activeTasks={activeTasks}
              onSelectMap={(mk) => {
                setSelectedMapKey(mk);
                setFocusedTaskId(null);
                setFocusRequest(null);
              }}
            />
          </div>
        </main>
      ) : (
        <main className="map-workspace">
          {sidebarOpen && (
            <MapSidebar
              mapKey={selectedMap.canonicalMapKey}
              mapNameKo={selectedMap.nameKo}
              allTasks={dataset.tasks}
              mapActiveTasks={mapActiveTasks}
              activeQuestIds={userState.activeQuestIds}
              hiddenTaskIds={hiddenTaskIds}
              focusedTaskId={focusedTaskId}
              interiorSpec={selectedMapInterior}
              onToggleQuest={handleToggleQuest}
              onToggleTaskVisibility={handleToggleTaskVisibility}
              onFocusLocation={handleFocusLocation}
            />
          )}

          <MapViewer
            key={selectedMap.canonicalMapKey}
            mapConfig={selectedMap}
            mapPoi={selectedMapPoi}
            interiorSpec={selectedMapInterior}
            mapActiveTasks={mapActiveTasks}
            hiddenTaskIds={hiddenTaskIds}
            overlays={userState.overlays}
            onUpdateOverlays={handleUpdateOverlays}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            focusRequest={focusRequest}
            onSelectFocusedTask={setFocusedTaskId}
            onOpenCutawayModal={(refId) => setCutawayModalState({ open: true, refId })}
            playerLocation={playerLocation}
            playerTrail={playerTrail}
            playerLocationNonce={playerLocationNonce}
            locationTracker={userState.locationTracker}
            onClearPlayerLocation={handleClearPlayerLocation}
            onOpenSettings={() => setSettingsOpen(true)}
          />
        </main>
      )}

      {questDrawerOpen && (
        <div
          className="modal-backdrop"
          onClick={() => setQuestDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="활성 퀘스트 관리"
        >
          <div
            className="modal-panel quest-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <strong style={{ fontSize: 16 }}>활성 퀘스트 관리</strong>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setQuestDrawerOpen(false)}
                aria-label="닫기"
              >
                <X size={16} />
              </button>
            </div>
            <ActiveQuestBar
              tasks={dataset.tasks}
              tasksById={dataset.tasksById}
              traders={dataset.traders}
              mapsConfig={dataset.mapsConfig}
              activeQuestIds={userState.activeQuestIds}
              onToggleQuest={handleToggleQuest}
              onAddQuestIds={handleAddQuestIds}
              onClearQuests={handleClearQuests}
              autoFocus
              compact
            />
          </div>
        </div>
      )}

      {cutawayModalState.open &&
        selectedMap &&
        selectedMapInterior &&
        selectedMapInterior.referenceMaps.length > 0 && (
          <InteriorCutawayModal
            mapNameKo={selectedMap.nameKo}
            referenceMaps={selectedMapInterior.referenceMaps}
            initialRefId={cutawayModalState.refId}
            onClose={() => setCutawayModalState({ open: false })}
          />
        )}

      <SettingsModal
        isOpen={settingsOpen}
        locationTracker={userState.locationTracker}
        overlays={userState.overlays}
        watcherStatus={watcherStatus}
        watcherError={watcherError}
        browserDirName={browserDirName}
        supportsBrowserDirPicker={supportsBrowserDirPicker}
        playerLocation={playerLocation}
        activeMapConfig={selectedMap}
        activeMapInterior={selectedMapInterior}
        onClose={() => setSettingsOpen(false)}
        onUpdateLocationTracker={handleUpdateLocationTracker}
        onUpdateOverlays={handleUpdateOverlays}
        onScanLatest={handleScanLatestScreenshot}
        onFillDefaultPath={handleFillDefaultScreenshotPath}
        onConnectBrowserDir={handleConnectBrowserDir}
        onDisconnectBrowserDir={handleDisconnectBrowserDir}
        onApplyParsedLocation={handleIncomingPlayerLocation}
        onClearPlayerLocation={handleClearPlayerLocation}
      />
    </div>
  );
}
