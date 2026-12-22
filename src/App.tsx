import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { X } from "lucide-react";
import type {
  EftLogInsightsResult,
  FleaMarketSnapshot,
  FleaOfferSoldEvent,
  FleaRatingEvent,
  HideoutTimerEntry,
  LocationTrackerSettings,
  MailExpiryItem,
  MarketGameMode,
  OverlaySettings,
  PlayerLocation,
  QuestLogEvent,
  QuestLogScanResult,
  QuestLogSyncSettings,
  QuestLogWatcherStatus,
  RaidLifecycleEvent,
  RaidMapDetectedEvent,
  SessionModeDetectedEvent,
  TarkovDataset,
  TarkovTask,
  UserState,
  WatcherStatus,
} from "./types/tarkov";
import { loadTarkovDataset } from "./lib/dataLoader";
import {
  DEFAULT_USER_STATE,
  isTauriRuntime,
  loadLogInsightsCache,
  loadUserState,
  saveLogInsightsCache,
  saveUserState,
  switchUserProfileMode,
  updateProfileSlice,
} from "./lib/persistence";
import { playAlertSound, type AlertSoundKind } from "./lib/audioAlerts";
import {
  fetchEconomyCatalog,
  getCachedEconomyCatalog,
  type EconomyCatalog,
} from "./lib/economyData";
import {
  fetchArsenalDataset,
  getCachedArsenalDataset,
  type ArsenalDataset,
} from "./lib/arsenalData";
import { parseTarkovScreenshotFilename } from "./lib/screenshotParser";
import {
  parseUploadedLogFiles,
  summarizeScanAgainstDataset,
} from "./lib/questLogParser";
import {
  mergeFleaRatings,
  mergeMailItems,
  parseUploadedLogInsights,
  summarizeMailInbox,
} from "./lib/eftLogInsights";
import {
  aggregateNeededItems,
  collectPrerequisiteChainIds,
  type AggregatedNeededItem,
} from "./lib/neededItems";
import {
  fetchFleaMarketSnapshot,
  getCachedMarketSnapshot,
} from "./lib/fleaMarket";
import {
  checkForAppUpdate,
  downloadAndInstallPendingUpdate,
  getCurrentAppVersion,
  INITIAL_UPDATE_STATE,
  type AppUpdateState,
} from "./lib/updater";
import { organizeQuests } from "./lib/questOrganization";
import { TopNav, type AppView, type LiveRaidBadgeState } from "./components/TopNav";
import { ActiveQuestBar } from "./components/ActiveQuestBar";
import { MapSelectorGrid } from "./components/MapSelectorGrid";
import { MapSidebar, type FocusRequest } from "./components/MapSidebar";
import { MapViewer } from "./components/MapViewer";
import { InteriorCutawayModal } from "./components/InteriorCutawayModal";
import { SettingsModal } from "./components/SettingsModal";
import { NeededItemsView } from "./components/NeededItemsView";
import { ProgressView } from "./components/ProgressView";
import { FleaMarketView } from "./components/FleaMarketView";
import { EconomyToolsView } from "./components/EconomyToolsView";
import { ArsenalView } from "./components/ArsenalView";
import { HideoutTimersModal } from "./components/HideoutTimersModal";
import { HistoryView } from "./components/HistoryView";
import { ExpiryInboxModal } from "./components/ExpiryInboxModal";
import { QuestDetailModal } from "./components/QuestDetailModal";
import { ItemDetailModal } from "./components/ItemDetailModal";

interface InAppToastItem {
  id: string;
  tone: "info" | "success" | "accent" | "warn";
  title: string;
  detail?: string;
}

const RUN_THROUGH_MS = 7 * 60 * 1000;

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

  const [activeView, setActiveView] = useState<AppView>("maps");
  const [progressInitialTab, setProgressInitialTab] = useState<"quests" | "hideout">("quests");
  const [selectedMapKey, setSelectedMapKey] = useState<string | null>(null);
  const [questDrawerOpen, setQuestDrawerOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<
    "location" | "questLogs" | "overlays" | "updates"
  >("location");
  const [updateState, setUpdateState] = useState<AppUpdateState>(INITIAL_UPDATE_STATE);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hiddenTaskIds, setHiddenTaskIds] = useState<Set<string>>(() => new Set());
  const [focusedTaskId, setFocusedTaskId] = useState<string | null>(null);
  const [focusedTaskNonce, setFocusedTaskNonce] = useState(0);
  const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
  const [cutawayModalState, setCutawayModalState] = useState<{
    open: boolean;
    refId?: string;
  }>({ open: false });
  const [questDetailHistory, setQuestDetailHistory] = useState<string[]>([]);
  const [itemDetailHistory, setItemDetailHistory] = useState<string[]>([]);

  const [playerLocation, setPlayerLocation] = useState<PlayerLocation | null>(null);
  const [playerTrail, setPlayerTrail] = useState<PlayerLocation[]>([]);
  const [playerLocationNonce, setPlayerLocationNonce] = useState(0);
  const [watcherStatus, setWatcherStatus] = useState<WatcherStatus | null>(null);
  const [watcherError, setWatcherError] = useState<string | null>(null);
  const [browserDirName, setBrowserDirName] = useState<string | null>(null);

  const [questLogWatcherStatus, setQuestLogWatcherStatus] =
    useState<QuestLogWatcherStatus | null>(null);
  const [questLogWatcherError, setQuestLogWatcherError] = useState<string | null>(null);
  const [recentQuestLogEvents, setRecentQuestLogEvents] = useState<QuestLogEvent[]>([]);
  const [lastQuestScanSummary, setLastQuestScanSummary] = useState<QuestLogScanResult | null>(
    null,
  );
  const [logInsights, setLogInsights] = useState<EftLogInsightsResult | null>(() =>
    loadLogInsightsCache(),
  );
  const [logInsightsLoading, setLogInsightsLoading] = useState(false);
  const [logInsightsError, setLogInsightsError] = useState<string | null>(null);
  const [expiryInboxOpen, setExpiryInboxOpen] = useState(false);
  const [autoSwitchToast, setAutoSwitchToast] = useState<{
    mapKey: string;
    mapNameKo: string;
    raidMode: string;
    isTransit: boolean;
    nonce: number;
  } | null>(null);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());

  const [marketSnapshot, setMarketSnapshot] = useState<FleaMarketSnapshot | null>(null);
  const [marketLoading, setMarketLoading] = useState(false);
  const [marketError, setMarketError] = useState<string | null>(null);
  const [marketAutoRefresh, setMarketAutoRefresh] = useState(true);
  const [economyCatalog, setEconomyCatalog] = useState<EconomyCatalog | null>(null);
  const [economyLoading, setEconomyLoading] = useState(false);
  const [economyError, setEconomyError] = useState<string | null>(null);
  const [arsenalDataset, setArsenalDataset] = useState<ArsenalDataset | null>(null);
  const [arsenalLoading, setArsenalLoading] = useState(false);
  const [arsenalError, setArsenalError] = useState<string | null>(null);
  const [timersModalOpen, setTimersModalOpen] = useState(false);
  const [liveRaid, setLiveRaid] = useState<LiveRaidBadgeState | null>(null);
  const [toasts, setToasts] = useState<InAppToastItem[]>([]);

  const focusNonceRef = useRef(0);
  const marketReqSeqRef = useRef(0);
  const economyReqSeqRef = useRef(0);
  const arsenalReqSeqRef = useRef(0);
  const runThroughNotifiedRef = useRef<number | null>(null);
  const browserDirHandleRef = useRef<BrowserDirectoryHandle | null>(null);
  const browserSeenFilesRef = useRef<Set<string>>(new Set());
  const autoSwitchEnabledRef = useRef(userState.questLogSync.autoSwitchMap);
  const autoSwitchProfileRef = useRef(userState.questLogSync.autoSwitchProfileByLog);
  const raidTimerEnabledRef = useRef(userState.questLogSync.raidTimerEnabled);
  const liveTradeAlertsRef = useRef(userState.questLogSync.liveTradeAlertsEnabled);
  const audioAlertsRef = useRef({
    enabled: userState.questLogSync.audioAlertsEnabled,
    volume: userState.questLogSync.audioVolume,
  });
  const selectedMapKeyRef = useRef<string | null>(selectedMapKey);
  const initialInsightsFetchedRef = useRef(false);

  autoSwitchEnabledRef.current = userState.questLogSync.autoSwitchMap;
  autoSwitchProfileRef.current = userState.questLogSync.autoSwitchProfileByLog;
  raidTimerEnabledRef.current = userState.questLogSync.raidTimerEnabled;
  liveTradeAlertsRef.current = userState.questLogSync.liveTradeAlertsEnabled;
  audioAlertsRef.current = {
    enabled: userState.questLogSync.audioAlertsEnabled,
    volume: userState.questLogSync.audioVolume,
  };
  selectedMapKeyRef.current = selectedMapKey;

  const pushToast = useCallback(
    (
      toast: Omit<InAppToastItem, "id">,
      soundKind?: AlertSoundKind,
    ) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [{ id, ...toast }, ...prev].slice(0, 4));
      if (soundKind && audioAlertsRef.current.enabled) {
        playAlertSound(soundKind, audioAlertsRef.current.volume);
      }
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6000);
    },
    [],
  );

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

  const activeModeRef = useRef<MarketGameMode>(userState.gameMode === "pve" ? "pve" : "regular");
  activeModeRef.current = userState.gameMode === "pve" ? "pve" : "regular";

  const handleToggleQuest = useCallback((taskId: string) => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const exists = p.activeQuestIds.includes(taskId);
        return {
          ...p,
          activeQuestIds: exists
            ? p.activeQuestIds.filter((id) => id !== taskId)
            : [...p.activeQuestIds, taskId],
        };
      });
    });
  }, []);

  const handleAddQuestIds = useCallback((taskIds: string[]) => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const set = new Set(p.activeQuestIds);
        for (const id of taskIds) set.add(id);
        return { ...p, activeQuestIds: Array.from(set) };
      });
    });
  }, []);

  const handleClearQuests = useCallback(() => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => ({ ...p, activeQuestIds: [] }));
    });
    setHiddenTaskIds(new Set());
    setFocusedTaskId(null);
  }, []);

  const pruneObjectivesForTasks = useCallback(
    (objIds: string[], completedIds: Iterable<string>): string[] => {
      if (!dataset || objIds.length === 0) return objIds;
      const removeObjSet = new Set<string>();
      for (const tid of completedIds) {
        const t = dataset.tasksById[tid];
        if (!t) continue;
        for (const o of t.objectives) {
          removeObjSet.add(o.id);
        }
      }
      if (removeObjSet.size === 0) return objIds;
      return objIds.filter((oid) => !removeObjSet.has(oid));
    },
    [dataset],
  );

  const handleToggleObjective = useCallback((objectiveId: string) => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const exists = p.completedObjectiveIds.includes(objectiveId);
        return {
          ...p,
          completedObjectiveIds: exists
            ? p.completedObjectiveIds.filter((id) => id !== objectiveId)
            : [...p.completedObjectiveIds, objectiveId],
        };
      });
    });
  }, []);

  const handleSetObjectivesCompleted = useCallback(
    (objectiveIds: string[], completed: boolean) => {
      if (objectiveIds.length === 0) return;
      const targetSet = new Set(objectiveIds);
      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => {
          const curr = new Set(p.completedObjectiveIds);
          let changed = false;
          for (const oid of targetSet) {
            if (completed) {
              if (!curr.has(oid)) {
                curr.add(oid);
                changed = true;
              }
            } else if (curr.delete(oid)) {
              changed = true;
            }
          }
          return changed ? { ...p, completedObjectiveIds: Array.from(curr) } : p;
        });
      });
    },
    [],
  );

  const handleCompleteQuest = useCallback(
    (taskId: string) => {
      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => ({
          ...p,
          completedQuestIds: p.completedQuestIds.includes(taskId)
            ? p.completedQuestIds
            : [...p.completedQuestIds, taskId],
          activeQuestIds: p.activeQuestIds.filter((id) => id !== taskId),
          completedObjectiveIds: pruneObjectivesForTasks(p.completedObjectiveIds, [taskId]),
        }));
      });
      setFocusedTaskId((prev) => (prev === taskId ? null : prev));
    },
    [pruneObjectivesForTasks],
  );

  const handleToggleCompletedQuest = useCallback(
    (taskId: string) => {
      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => {
          const exists = p.completedQuestIds.includes(taskId);
          return {
            ...p,
            completedQuestIds: exists
              ? p.completedQuestIds.filter((id) => id !== taskId)
              : [...p.completedQuestIds, taskId],
            activeQuestIds: exists
              ? p.activeQuestIds
              : p.activeQuestIds.filter((id) => id !== taskId),
            completedObjectiveIds: exists
              ? p.completedObjectiveIds
              : pruneObjectivesForTasks(p.completedObjectiveIds, [taskId]),
          };
        });
      });
    },
    [pruneObjectivesForTasks],
  );

  const handleCompleteQuestWithPrereqs = useCallback(
    (taskId: string) => {
      if (!dataset) return;
      const chain = collectPrerequisiteChainIds(taskId, dataset.tasksById);
      const chainSet = new Set(chain);
      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => {
          const compSet = new Set(p.completedQuestIds);
          for (const id of chain) compSet.add(id);
          return {
            ...p,
            completedQuestIds: Array.from(compSet),
            activeQuestIds: p.activeQuestIds.filter((id) => !chainSet.has(id)),
            completedObjectiveIds: pruneObjectivesForTasks(p.completedObjectiveIds, chain),
          };
        });
      });
    },
    [dataset, pruneObjectivesForTasks],
  );

  const handleCompleteQuestIds = useCallback(
    (taskIds: string[]) => {
      if (taskIds.length === 0) return;
      const idSet = new Set(taskIds);
      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => {
          const compSet = new Set(p.completedQuestIds);
          for (const id of taskIds) compSet.add(id);
          return {
            ...p,
            completedQuestIds: Array.from(compSet),
            activeQuestIds: p.activeQuestIds.filter((id) => !idSet.has(id)),
            completedObjectiveIds: pruneObjectivesForTasks(p.completedObjectiveIds, taskIds),
          };
        });
      });
    },
    [pruneObjectivesForTasks],
  );

  const handleResetCompletedQuests = useCallback(() => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => ({ ...p, completedQuestIds: [] }));
    });
  }, []);

  const handleSetHideoutLevel = useCallback((stationId: string, level: number) => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const next = { ...p.hideoutLevels };
        if (level <= 0) {
          delete next[stationId];
        } else {
          next[stationId] = Math.floor(level);
        }
        return { ...p, hideoutLevels: next };
      });
    });
  }, []);

  const handleResetHideoutLevels = useCallback(() => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => ({ ...p, hideoutLevels: {} }));
    });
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

  const handleUpdateQuestLogSync = useCallback((questLogSync: QuestLogSyncSettings) => {
    setUserState((prev) => ({ ...prev, questLogSync }));
  }, []);

  const marketMode: MarketGameMode = userState.gameMode === "pve" ? "pve" : "regular";

  const handleChangeMarketMode = useCallback((mode: MarketGameMode) => {
    setUserState((prev) => switchUserProfileMode(prev, mode));
    setFocusedTaskId(null);
    setHiddenTaskIds(new Set());
  }, []);

  const handleAddHideoutTimer = useCallback(
    (entry: {
      kind: HideoutTimerEntry["kind"];
      label: string;
      durationSec: number;
      stationNameKo?: string | null;
      iconLink?: string | null;
    }) => {
      const now = Date.now();
      const newTimer: HideoutTimerEntry = {
        id: `timer-${now}-${Math.random().toString(36).slice(2, 6)}`,
        kind: entry.kind,
        label: entry.label,
        stationNameKo: entry.stationNameKo ?? null,
        iconLink: entry.iconLink ?? null,
        startedAtMs: now,
        endsAtMs: now + Math.max(10, entry.durationSec) * 1000,
        gameMode: activeModeRef.current,
        notified: false,
      };
      setUserState((prev) => ({
        ...prev,
        hideoutTimers: [...prev.hideoutTimers, newTimer],
      }));
      pushToast({
        tone: "info",
        title: `타이머 시작: ${entry.label}`,
      });
    },
    [pushToast],
  );

  const handleRemoveHideoutTimer = useCallback((id: string) => {
    setUserState((prev) => ({
      ...prev,
      hideoutTimers: prev.hideoutTimers.filter((t) => t.id !== id),
    }));
  }, []);

  const handleClearFinishedTimers = useCallback(() => {
    const now = Date.now();
    setUserState((prev) => ({
      ...prev,
      hideoutTimers: prev.hideoutTimers.filter((t) => t.endsAtMs > now),
    }));
  }, []);

  const refreshEconomyCatalog = useCallback(
    async (mode: MarketGameMode, force = false) => {
      const seq = ++economyReqSeqRef.current;
      const cached = getCachedEconomyCatalog(mode);
      if (cached) {
        setEconomyCatalog(cached);
      }
      setEconomyLoading(true);
      setEconomyError(null);
      try {
        const cat = await fetchEconomyCatalog(mode, { force });
        if (economyReqSeqRef.current === seq) {
          setEconomyCatalog(cat);
        }
      } catch (err) {
        if (economyReqSeqRef.current === seq) {
          setEconomyError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (economyReqSeqRef.current === seq) {
          setEconomyLoading(false);
        }
      }
    },
    [],
  );

  const refreshArsenal = useCallback(
    async (mode: MarketGameMode, force = false) => {
      const seq = ++arsenalReqSeqRef.current;
      const cached = getCachedArsenalDataset(mode);
      if (cached) {
        setArsenalDataset(cached);
      }
      setArsenalLoading(true);
      setArsenalError(null);
      try {
        const ds = await fetchArsenalDataset(mode, { force });
        if (arsenalReqSeqRef.current === seq) {
          setArsenalDataset(ds);
        }
      } catch (err) {
        if (arsenalReqSeqRef.current === seq) {
          setArsenalError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (arsenalReqSeqRef.current === seq) {
          setArsenalLoading(false);
        }
      }
    },
    [],
  );

  const refreshMarket = useCallback(
    async (mode: MarketGameMode, force = false) => {
      const seq = ++marketReqSeqRef.current;
      const cached = getCachedMarketSnapshot(mode);
      if (cached) {
        setMarketSnapshot(cached);
      }
      setMarketLoading(true);
      setMarketError(null);
      try {
        const snap = await fetchFleaMarketSnapshot(mode, { force });
        if (marketReqSeqRef.current === seq) {
          setMarketSnapshot(snap);
        }
      } catch (err) {
        if (marketReqSeqRef.current === seq) {
          setMarketError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (marketReqSeqRef.current === seq) {
          setMarketLoading(false);
        }
      }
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

  const handleFillDefaultQuestLogsDir = useCallback(async (): Promise<string | null> => {
    if (!isTauriRuntime()) return null;
    try {
      const def = await invoke<string>("get_default_eft_logs_dir");
      return def || null;
    } catch (err) {
      setQuestLogWatcherError(err instanceof Error ? err.message : String(err));
      return null;
    }
  }, []);

  const updateLogInsights = useCallback((next: EftLogInsightsResult) => {
    setLogInsights(next);
    saveLogInsightsCache(next);
  }, []);

  const handleRefreshLogInsights = useCallback(
    async (overridePath?: string): Promise<EftLogInsightsResult | null> => {
      const targetPath = (overridePath ?? userState.questLogSync.logsDir).trim();
      if (!isTauriRuntime() || !targetPath) return null;
      setLogInsightsLoading(true);
      setLogInsightsError(null);
      try {
        const res = await invoke<EftLogInsightsResult>("scan_eft_log_insights", {
          path: targetPath,
          gameModeFilter: userState.questLogSync.gameModeFilter,
        });
        updateLogInsights(res);
        return res;
      } catch (err) {
        setLogInsightsError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        setLogInsightsLoading(false);
      }
    },
    [userState.questLogSync.logsDir, userState.questLogSync.gameModeFilter, updateLogInsights],
  );

  const handleScanQuestLogs = useCallback(
    async (overridePath?: string): Promise<QuestLogScanResult | null> => {
      const targetPath = (overridePath ?? userState.questLogSync.logsDir).trim();
      if (!isTauriRuntime()) return null;
      try {
        setQuestLogWatcherError(null);
        const [res, insightsRes] = await Promise.all([
          invoke<QuestLogScanResult>("scan_quest_logs", {
            path: targetPath,
            gameModeFilter: userState.questLogSync.gameModeFilter,
          }),
          invoke<EftLogInsightsResult>("scan_eft_log_insights", {
            path: targetPath,
            gameModeFilter: userState.questLogSync.gameModeFilter,
          }).catch(() => null),
        ]);
        setLastQuestScanSummary(res);
        if (insightsRes) {
          updateLogInsights(insightsRes);
        }
        return res;
      } catch (err) {
        setQuestLogWatcherError(err instanceof Error ? err.message : String(err));
        return null;
      }
    },
    [userState.questLogSync.logsDir, userState.questLogSync.gameModeFilter, updateLogInsights],
  );

  const handleParseUploadedQuestLogs = useCallback(
    async (files: File[]): Promise<QuestLogScanResult | null> => {
      if (files.length === 0) return null;
      try {
        setQuestLogWatcherError(null);
        setLogInsightsLoading(true);
        setLogInsightsError(null);
        const [res, insightsRes] = await Promise.all([
          parseUploadedLogFiles(files, userState.questLogSync.gameModeFilter),
          parseUploadedLogInsights(files, userState.questLogSync.gameModeFilter),
        ]);
        setLastQuestScanSummary(res);
        updateLogInsights(insightsRes);
        return res;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setQuestLogWatcherError(msg);
        setLogInsightsError(msg);
        return null;
      } finally {
        setLogInsightsLoading(false);
      }
    },
    [userState.questLogSync.gameModeFilter, updateLogInsights],
  );

  const handleDismissMailIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const set = new Set(p.dismissedMailIds);
        let changed = false;
        for (const id of ids) {
          if (!set.has(id)) {
            set.add(id);
            changed = true;
          }
        }
        return changed ? { ...p, dismissedMailIds: Array.from(set) } : p;
      });
    });
  }, []);

  const handleRestoreMailIds = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const removeSet = new Set(ids);
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => ({
        ...p,
        dismissedMailIds: p.dismissedMailIds.filter((id) => !removeSet.has(id)),
      }));
    });
  }, []);

  const handleClearDismissedMails = useCallback(() => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => ({ ...p, dismissedMailIds: [] }));
    });
  }, []);

  const handleToggleCultistRecipeUsed = useCallback((recipeId: string) => {
    setUserState((prev) => {
      const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
      return updateProfileSlice(prev, mode, (p) => {
        const exists = p.usedCultistRecipeIds.includes(recipeId);
        return {
          ...p,
          usedCultistRecipeIds: exists
            ? p.usedCultistRecipeIds.filter((id) => id !== recipeId)
            : [...p.usedCultistRecipeIds, recipeId],
        };
      });
    });
  }, []);

  const handleApplyQuestLogScan = useCallback(
    (
      scan: QuestLogScanResult,
      applyMode: "merge" | "replace",
    ): {
      addedActive: number;
      addedCompleted: number;
      totalCompleted: number;
      totalActive: number;
    } => {
      if (!dataset) {
        return { addedActive: 0, addedCompleted: 0, totalCompleted: 0, totalActive: 0 };
      }
      const summary = summarizeScanAgainstDataset(scan, dataset.tasksById);
      const { autoAddStarted, autoCompleteFinished, autoCompletePrereqs } =
        userState.questLogSync;

      let completedList =
        autoCompleteFinished || applyMode === "replace" ? [...summary.knownCompletedIds] : [];
      if (autoCompletePrereqs && completedList.length > 0) {
        const expanded = new Set<string>(completedList);
        for (const tid of completedList) {
          for (const pid of collectPrerequisiteChainIds(tid, dataset.tasksById)) {
            expanded.add(pid);
          }
        }
        completedList = Array.from(expanded);
      }

      const prevCompletedSet = new Set(userState.completedQuestIds);
      const prevActiveSet = new Set(userState.activeQuestIds);

      let nextCompletedIds: string[];
      let nextActiveIds: string[];

      if (applyMode === "replace") {
        const nextCompSet = new Set(completedList);
        nextCompletedIds = completedList;
        nextActiveIds = summary.knownActiveIds.filter((id) => !nextCompSet.has(id));
      } else {
        const nextCompSet = new Set(prevCompletedSet);
        for (const id of completedList) nextCompSet.add(id);
        nextCompletedIds = Array.from(nextCompSet);

        const nextActSet = new Set(
          userState.activeQuestIds.filter((id) => !nextCompSet.has(id)),
        );
        if (autoAddStarted) {
          for (const id of summary.knownActiveIds) {
            if (!nextCompSet.has(id)) nextActSet.add(id);
          }
        }
        nextActiveIds = Array.from(nextActSet);
      }

      const addedCompleted = nextCompletedIds.filter((id) => !prevCompletedSet.has(id)).length;
      const addedActive = nextActiveIds.filter((id) => !prevActiveSet.has(id)).length;

      setUserState((prev) => {
        const mode: MarketGameMode = prev.gameMode === "pve" ? "pve" : "regular";
        return updateProfileSlice(prev, mode, (p) => ({
          ...p,
          completedQuestIds: nextCompletedIds,
          activeQuestIds: nextActiveIds,
          completedObjectiveIds: pruneObjectivesForTasks(p.completedObjectiveIds, nextCompletedIds),
        }));
      });

      setRecentQuestLogEvents([...summary.knownEvents].reverse().slice(0, 20));

      return {
        addedActive,
        addedCompleted,
        totalCompleted: nextCompletedIds.length,
        totalActive: nextActiveIds.length,
      };
    },
    [
      dataset,
      userState.questLogSync,
      userState.completedQuestIds,
      userState.activeQuestIds,
    ],
  );

  const handleIncomingQuestLogEvents = useCallback(
    (events: QuestLogEvent[]) => {
      if (!dataset || events.length === 0) return;
      const known = events.filter((ev) => Boolean(dataset.tasksById[ev.taskId]));
      if (known.length === 0) return;

      setRecentQuestLogEvents((prev) => {
        const combined = [...[...known].reverse(), ...prev];
        return combined.slice(0, 20);
      });

      setUserState((prev) => {
        if (!prev.questLogSync.enabled) return prev;
        const { autoAddStarted, autoCompleteFinished, autoCompletePrereqs } = prev.questLogSync;
        if (!autoAddStarted && !autoCompleteFinished) return prev;

        // Route each event into its own PvE/PvP profile slice
        let nextState = prev;
        const byMode: Record<MarketGameMode, QuestLogEvent[]> = { regular: [], pve: [] };
        for (const ev of known) {
          const targetMode: MarketGameMode =
            ev.gameMode === "pve"
              ? "pve"
              : ev.gameMode === "pvp" || ev.gameMode === "regular"
                ? "regular"
                : prev.gameMode === "pve"
                  ? "pve"
                  : "regular";
          byMode[targetMode].push(ev);
        }

        for (const mode of ["regular", "pve"] as MarketGameMode[]) {
          const list = byMode[mode];
          if (list.length === 0) continue;
          nextState = updateProfileSlice(nextState, mode, (p) => {
            const compSet = new Set(p.completedQuestIds);
            const actSet = new Set(p.activeQuestIds);
            let changed = false;

            for (const ev of list) {
              if (ev.kind === "completed" && autoCompleteFinished) {
                const idsToComplete = autoCompletePrereqs
                  ? collectPrerequisiteChainIds(ev.taskId, dataset.tasksById)
                  : [ev.taskId];
                for (const cid of idsToComplete) {
                  if (!compSet.has(cid)) {
                    compSet.add(cid);
                    changed = true;
                  }
                  if (actSet.delete(cid)) {
                    changed = true;
                  }
                }
              } else if (ev.kind === "started" && autoAddStarted) {
                if (!compSet.has(ev.taskId) && !actSet.has(ev.taskId)) {
                  actSet.add(ev.taskId);
                  changed = true;
                }
              } else if (ev.kind === "failed") {
                if (actSet.delete(ev.taskId)) {
                  changed = true;
                }
              }
            }

            if (!changed) return p;
            return {
              ...p,
              completedQuestIds: Array.from(compSet),
              activeQuestIds: Array.from(actSet),
              completedObjectiveIds: pruneObjectivesForTasks(p.completedObjectiveIds, compSet),
            };
          });
        }
        return nextState;
      });
    },
    [dataset, pruneObjectivesForTasks],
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

  // Tauri native quest + map + mail live watcher event listeners & lifecycle
  useEffect(() => {
    if (!isTauriRuntime()) return;
    let unlistenQuest: UnlistenFn | null = null;
    let unlistenMap: UnlistenFn | null = null;
    let unlistenMail: UnlistenFn | null = null;
    let unlistenRating: UnlistenFn | null = null;
    let unlistenFleaSold: UnlistenFn | null = null;
    let unlistenRaidLife: UnlistenFn | null = null;
    let unlistenMode: UnlistenFn | null = null;
    let cancelled = false;

    listen<QuestLogEvent[]>("quest-log-events", (event) => {
      if (!cancelled && Array.isArray(event.payload)) {
        handleIncomingQuestLogEvents(event.payload);
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenQuest = fn;
      })
      .catch((err) => {
        console.warn("Failed to listen quest-log-events:", err);
      });

    listen<MailExpiryItem[]>("mail-expiry-events", (event) => {
      if (cancelled || !Array.isArray(event.payload) || event.payload.length === 0) return;
      setLogInsights((prev) => {
        const base: EftLogInsightsResult = prev ?? {
          resolvedPath: userState.questLogSync.logsDir || "",
          sessionsScanned: 1,
          raids: [],
          mails: [],
          fleaRatings: [],
          detectedModes: [],
          latestRaidAt: null,
        };
        const next: EftLogInsightsResult = {
          ...base,
          mails: mergeMailItems(base.mails, event.payload),
        };
        saveLogInsightsCache(next);
        return next;
      });
      if (liveTradeAlertsRef.current) {
        const btrMails = event.payload.filter((m) => m.category === "btr_delivery");
        if (btrMails.length > 0) {
          pushToast(
            {
              tone: "accent",
              title: `BTR 배송 도착 (${btrMails.length}건)`,
              detail: "만료 알림함에서 배송 품목을 확인하세요",
            },
            "btr_delivery",
          );
        }
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenMail = fn;
      })
      .catch((err) => {
        console.warn("Failed to listen mail-expiry-events:", err);
      });

    listen<FleaRatingEvent[]>("flea-rating-events", (event) => {
      if (cancelled || !Array.isArray(event.payload) || event.payload.length === 0) return;
      setLogInsights((prev) => {
        const base: EftLogInsightsResult = prev ?? {
          resolvedPath: userState.questLogSync.logsDir || "",
          sessionsScanned: 1,
          raids: [],
          mails: [],
          fleaRatings: [],
          detectedModes: [],
          latestRaidAt: null,
        };
        const next: EftLogInsightsResult = {
          ...base,
          fleaRatings: mergeFleaRatings(base.fleaRatings, event.payload),
        };
        saveLogInsightsCache(next);
        return next;
      });
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenRating = fn;
      })
      .catch((err) => {
        console.warn("Failed to listen flea-rating-events:", err);
      });

    listen<RaidMapDetectedEvent>("raid-map-detected", (event) => {
      if (cancelled || !event.payload || !autoSwitchEnabledRef.current || !dataset) return;
      const mapCfg = dataset.mapsConfig[event.payload.mapKey];
      if (!mapCfg) return;

      const targetKey = mapCfg.canonicalMapKey || event.payload.mapKey;
      const isDifferentMap = selectedMapKeyRef.current !== targetKey;
      setActiveView("maps");
      setSelectedMapKey(targetKey);
      if (isDifferentMap) {
        setFocusedTaskId(null);
        setFocusRequest(null);
        setCutawayModalState({ open: false });
        handleClearPlayerLocation();
      }
      setAutoSwitchToast({
        mapKey: targetKey,
        mapNameKo: mapCfg.nameKo,
        raidMode: event.payload.raidMode,
        isTransit: event.payload.isTransit,
        nonce: Date.now(),
      });
      window.setTimeout(() => {
        void handleRefreshLogInsights();
      }, 1500);
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenMap = fn;
      })
      .catch((err) => {
        console.warn("Failed to listen raid-map-detected:", err);
      });

    listen<FleaOfferSoldEvent[]>("flea-offer-sold-events", (event) => {
      if (cancelled || !Array.isArray(event.payload) || event.payload.length === 0) return;
      if (!liveTradeAlertsRef.current) return;
      const latest = event.payload[event.payload.length - 1];
      const itemName =
        dataset?.itemsLookupById[latest.handbookId]?.nameKo ||
        dataset?.neededItemsById[latest.handbookId]?.nameKo ||
        latest.handbookId.slice(-6);
      pushToast(
        {
          tone: "success",
          title: `플리마켓 판매 완료: ${itemName} ×${latest.count}`,
          detail: event.payload.length > 1 ? `외 ${event.payload.length - 1}건 동시 판매됨` : "수령 기한은 만료 알림함에서 추적됩니다",
        },
        "flea_sold",
      );
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenFleaSold = fn;
      })
      .catch(() => {});

    listen<SessionModeDetectedEvent>("session-mode-detected", (event) => {
      if (cancelled || !event.payload || !autoSwitchProfileRef.current) return;
      const nextMode: MarketGameMode = event.payload.gameMode === "pve" ? "pve" : "regular";
      if (activeModeRef.current === nextMode) return;
      setUserState((prev) => switchUserProfileMode(prev, nextMode));
      setFocusedTaskId(null);
      setHiddenTaskIds(new Set());
      pushToast({
        tone: "info",
        title: `프로필 자동 전환: ${nextMode === "pve" ? "PVE" : "PVP"}`,
        detail: "EFT 로그에서 세션 모드가 감지되었습니다",
      });
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenMode = fn;
      })
      .catch(() => {});

    listen<RaidLifecycleEvent[]>("raid-lifecycle-events", (event) => {
      if (cancelled || !Array.isArray(event.payload) || event.payload.length === 0) return;
      if (!raidTimerEnabledRef.current) return;
      for (const ev of event.payload) {
        const mapNameKo = ev.mapKey ? dataset?.mapsConfig[ev.mapKey]?.nameKo : undefined;
        if (ev.phase === "matching" || ev.phase === "loading") {
          setLiveRaid((prev) => ({
            phase: ev.phase === "loading" ? "loading" : "matching",
            mapNameKo: mapNameKo ?? prev?.mapNameKo,
            timeVariant: ev.timeVariant ?? prev?.timeVariant ?? null,
            startedAtMs: prev?.startedAtMs ?? Date.now(),
            deployedAtMs: null,
          }));
        } else if (ev.phase === "matched") {
          setLiveRaid((prev) => ({
            phase: "matched",
            mapNameKo: mapNameKo ?? prev?.mapNameKo,
            timeVariant: ev.timeVariant ?? prev?.timeVariant ?? null,
            startedAtMs: prev?.startedAtMs ?? Date.now(),
            deployedAtMs: null,
          }));
          pushToast(
            {
              tone: "info",
              title: `매칭 완료${mapNameKo ? ` · ${mapNameKo}` : ""}`,
              detail: "로딩 완료 후 곧 출격합니다",
            },
            "match_found",
          );
        } else if (ev.phase === "deployed") {
          const now = Date.now();
          runThroughNotifiedRef.current = null;
          setLiveRaid((prev) => ({
            phase: "deployed",
            mapNameKo: mapNameKo ?? prev?.mapNameKo,
            timeVariant: ev.timeVariant ?? prev?.timeVariant ?? null,
            startedAtMs: prev?.startedAtMs ?? now,
            deployedAtMs: now,
          }));
          pushToast(
            {
              tone: "success",
              title: `레이드 출격 (Deploy)${mapNameKo ? ` · ${mapNameKo}` : ""}`,
              detail: "런스루 해제(7분) 카운트다운 시작",
            },
            "raid_deployed",
          );
        } else if (ev.phase === "ended" || ev.phase === "cancelled") {
          runThroughNotifiedRef.current = null;
          setLiveRaid(null);
        }
      }
    })
      .then((fn) => {
        if (cancelled) fn();
        else unlistenRaidLife = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (unlistenQuest) unlistenQuest();
      if (unlistenMail) unlistenMail();
      if (unlistenRating) unlistenRating();
      if (unlistenMap) unlistenMap();
      if (unlistenFleaSold) unlistenFleaSold();
      if (unlistenRaidLife) unlistenRaidLife();
      if (unlistenMode) unlistenMode();
    };
  }, [
    dataset,
    handleIncomingQuestLogEvents,
    handleClearPlayerLocation,
    handleRefreshLogInsights,
    pushToast,
    userState.questLogSync.logsDir,
  ]);

  useEffect(() => {
    if (!stateLoaded || !isTauriRuntime()) return;
    const {
      enabled,
      autoSwitchMap,
      expiryAlertsEnabled,
      autoSwitchProfileByLog,
      raidTimerEnabled,
      liveTradeAlertsEnabled,
      logsDir,
      gameModeFilter,
    } = userState.questLogSync;
    const anyEnabled =
      enabled ||
      autoSwitchMap ||
      expiryAlertsEnabled ||
      autoSwitchProfileByLog ||
      raidTimerEnabled ||
      liveTradeAlertsEnabled;

    if (!anyEnabled || !logsDir.trim()) {
      void invoke<QuestLogWatcherStatus>("stop_quest_log_watcher")
        .then((st) => {
          setQuestLogWatcherStatus(st);
          setQuestLogWatcherError(null);
        })
        .catch(() => {});
      return;
    }

    let cancelled = false;
    invoke<QuestLogWatcherStatus>("start_quest_log_watcher", {
      path: logsDir.trim(),
      gameModeFilter,
    })
      .then((st) => {
        if (cancelled) return;
        setQuestLogWatcherStatus(st);
        setQuestLogWatcherError(st.lastError ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setQuestLogWatcherStatus(null);
        setQuestLogWatcherError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [
    stateLoaded,
    userState.questLogSync.enabled,
    userState.questLogSync.autoSwitchMap,
    userState.questLogSync.expiryAlertsEnabled,
    userState.questLogSync.autoSwitchProfileByLog,
    userState.questLogSync.raidTimerEnabled,
    userState.questLogSync.liveTradeAlertsEnabled,
    userState.questLogSync.logsDir,
    userState.questLogSync.gameModeFilter,
  ]);

  // Initial background log insights scan when Tauri logsDir is configured
  useEffect(() => {
    if (!stateLoaded || !isTauriRuntime()) return;
    if (!userState.questLogSync.logsDir.trim() || initialInsightsFetchedRef.current) return;
    initialInsightsFetchedRef.current = true;
    void handleRefreshLogInsights();
  }, [stateLoaded, userState.questLogSync.logsDir, handleRefreshLogInsights]);

  // Adaptive clock ticker: 1s when raid deployed or hideout timers active, else 60s
  const hasFastTick =
    Boolean(liveRaid && liveRaid.phase === "deployed") ||
    userState.hideoutTimers.some((t) => t.endsAtMs > clockNowMs);
  useEffect(() => {
    const intervalMs = hasFastTick ? 1_000 : 60_000;
    const timer = window.setInterval(() => setClockNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [hasFastTick]);

  // Run-through 7-minute alert
  useEffect(() => {
    if (!liveRaid || liveRaid.phase !== "deployed" || !liveRaid.deployedAtMs) return;
    if (runThroughNotifiedRef.current === liveRaid.deployedAtMs) return;
    if (clockNowMs - liveRaid.deployedAtMs >= RUN_THROUGH_MS) {
      runThroughNotifiedRef.current = liveRaid.deployedAtMs;
      pushToast(
        {
          tone: "success",
          title: "런스루(Run-Through) 해제 — 7분 경과!",
          detail: "이제 탈출해도 생존(Survived) 처리됩니다",
        },
        "run_through_safe",
      );
    }
  }, [liveRaid, clockNowMs, pushToast]);

  // Hideout timer completion alert
  useEffect(() => {
    const newlyDone = userState.hideoutTimers.filter(
      (t) => !t.notified && t.endsAtMs <= clockNowMs,
    );
    if (newlyDone.length === 0) return;
    const doneIds = new Set(newlyDone.map((t) => t.id));
    setUserState((prev) => ({
      ...prev,
      hideoutTimers: prev.hideoutTimers.map((t) =>
        doneIds.has(t.id) ? { ...t, notified: true } : t,
      ),
    }));
    for (const t of newlyDone) {
      pushToast(
        {
          tone: "accent",
          title: `타이머 완료: ${t.label}`,
          detail: t.stationNameKo ?? "하이드아웃 수령 가능",
        },
        "timer_done",
      );
    }
  }, [userState.hideoutTimers, clockNowMs, pushToast]);

  // Auto-hide auto-map-switch toast
  useEffect(() => {
    if (!autoSwitchToast) return;
    const timer = window.setTimeout(() => setAutoSwitchToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [autoSwitchToast]);

  // Flea Market live fetch when viewing market, items, economy, or map (for key prices)
  useEffect(() => {
    if (!stateLoaded) return;
    if (
      activeView !== "market" &&
      activeView !== "items" &&
      activeView !== "economy" &&
      !(activeView === "maps" && selectedMapKey)
    ) {
      return;
    }
    const cached = getCachedMarketSnapshot(marketMode);
    if (cached) {
      setMarketSnapshot(cached);
    }
    void refreshMarket(marketMode, false);
  }, [stateLoaded, activeView, selectedMapKey, marketMode, refreshMarket]);

  // Economy crafts & barters fetch when viewing economy tab
  useEffect(() => {
    if (!stateLoaded || activeView !== "economy") return;
    const cached = getCachedEconomyCatalog(marketMode);
    if (cached) {
      setEconomyCatalog(cached);
    }
    void refreshEconomyCatalog(marketMode, false);
  }, [stateLoaded, activeView, marketMode, refreshEconomyCatalog]);

  // Arsenal ammo/weapons/mods fetch when viewing arsenal tab
  useEffect(() => {
    if (!stateLoaded || activeView !== "arsenal") return;
    const cached = getCachedArsenalDataset(marketMode);
    if (cached) {
      setArsenalDataset(cached);
    }
    void refreshArsenal(marketMode, false);
  }, [stateLoaded, activeView, marketMode, refreshArsenal]);

  // Auto-refresh live Flea prices every 5 minutes once loaded
  const hasMarketSnapshot = Boolean(marketSnapshot);
  useEffect(() => {
    if (!stateLoaded || !marketAutoRefresh || !hasMarketSnapshot) return;
    const timer = window.setInterval(() => {
      void refreshMarket(marketMode, true);
    }, 5 * 60 * 1000);
    return () => window.clearInterval(timer);
  }, [stateLoaded, marketAutoRefresh, hasMarketSnapshot, marketMode, refreshMarket]);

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

  const handleSelectFocusedTask = useCallback((taskId: string | null) => {
    setFocusedTaskId(taskId);
    if (taskId) {
      setFocusedTaskNonce((n) => n + 1);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getCurrentAppVersion().then((version) => {
      if (active) {
        setUpdateState((prev) => ({ ...prev, currentVersion: version }));
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const handleCheckForUpdates = useCallback(async (silent = false) => {
    if (!silent) {
      setUpdateState((prev) => ({
        ...prev,
        status: "checking",
        error: null,
      }));
    }
    try {
      const res = await checkForAppUpdate();
      if (!res.supported) {
        setUpdateState((prev) => ({
          ...prev,
          status: silent ? "idle" : "unsupported",
          checkedAtMs: Date.now(),
          error: null,
        }));
        return;
      }
      if (res.update) {
        const found = res.update;
        setUpdateState((prev) => ({
          ...prev,
          status: "available",
          currentVersion: found.currentVersion || prev.currentVersion,
          availableVersion: found.version,
          releaseNotes: found.body,
          releaseDate: found.date,
          downloadedBytes: 0,
          totalBytes: null,
          progressPercent: null,
          error: null,
          checkedAtMs: Date.now(),
        }));
      } else {
        setUpdateState((prev) => ({
          ...prev,
          status: silent ? prev.status : "up-to-date",
          availableVersion: null,
          releaseNotes: null,
          releaseDate: null,
          error: null,
          checkedAtMs: Date.now(),
        }));
      }
    } catch (err) {
      if (silent) {
        return;
      }
      setUpdateState((prev) => ({
        ...prev,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
        checkedAtMs: Date.now(),
      }));
    }
  }, []);

  const handleInstallUpdate = useCallback(async () => {
    setUpdateState((prev) => ({
      ...prev,
      status: "downloading",
      downloadedBytes: 0,
      totalBytes: null,
      progressPercent: 0,
      error: null,
    }));
    try {
      await downloadAndInstallPendingUpdate((prog) => {
        setUpdateState((prev) => ({
          ...prev,
          status: prog.phase,
          downloadedBytes: prog.downloadedBytes,
          totalBytes: prog.totalBytes,
          progressPercent: prog.progressPercent,
        }));
      });
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        status: "error",
        error: err instanceof Error ? err.message : String(err),
      }));
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    const timer = window.setTimeout(() => {
      void handleCheckForUpdates(true);
    }, 3200);
    return () => window.clearTimeout(timer);
  }, [handleCheckForUpdates]);

  const handleOpenQuestDetail = useCallback((taskId: string) => {
    setQuestDetailHistory([taskId]);
  }, []);

  const handleNavigateQuestDetail = useCallback((taskId: string) => {
    setQuestDetailHistory((prev) =>
      prev[prev.length - 1] === taskId ? prev : [...prev, taskId],
    );
  }, []);

  const handleBackQuestDetail = useCallback(() => {
    setQuestDetailHistory((prev) => prev.slice(0, -1));
  }, []);

  const handleCloseQuestDetail = useCallback(() => {
    setQuestDetailHistory([]);
  }, []);

  const handleOpenItemDetail = useCallback(
    (itemId: string) => {
      if (!itemId) return;
      setItemDetailHistory((prev) =>
        prev[prev.length - 1] === itemId ? prev : [...prev, itemId],
      );
      if (!marketSnapshot || marketSnapshot.mode !== marketMode) {
        void refreshMarket(marketMode);
      }
      if (!arsenalDataset || arsenalDataset.mode !== marketMode) {
        void refreshArsenal(marketMode);
      }
    },
    [marketSnapshot, arsenalDataset, marketMode, refreshMarket, refreshArsenal],
  );

  const handleBackItemDetail = useCallback(() => {
    setItemDetailHistory((prev) => prev.slice(0, -1));
  }, []);

  const handleCloseItemDetail = useCallback(() => {
    setItemDetailHistory([]);
  }, []);

  const activeItemDetailId =
    itemDetailHistory.length > 0
      ? itemDetailHistory[itemDetailHistory.length - 1]
      : null;

  const handleOpenMapForQuest = useCallback(
    (mapKey: string, taskId: string) => {
      setUserState((prev) => {
        if (
          prev.completedQuestIds.includes(taskId) ||
          prev.activeQuestIds.includes(taskId)
        ) {
          return prev;
        }
        return {
          ...prev,
          activeQuestIds: [...prev.activeQuestIds, taskId],
        };
      });
      setActiveView("maps");
      setSelectedMapKey(mapKey);
      setFocusedTaskId(taskId);
      setFocusedTaskNonce((n) => n + 1);
      setFocusRequest(null);
      setQuestDetailHistory([]);
      setQuestDrawerOpen(false);
    },
    [],
  );

  const taskMetaById = useMemo(() => {
    if (!dataset) return {};
    return organizeQuests(
      dataset.tasks,
      dataset.tasksById,
      dataset.traders,
      dataset.tradersById,
    ).metaByTaskId;
  }, [dataset]);

  const completedQuestSet = useMemo(
    () => new Set(userState.completedQuestIds),
    [userState.completedQuestIds],
  );
  const activeQuestSet = useMemo(
    () => new Set(userState.activeQuestIds),
    [userState.activeQuestIds],
  );
  const completedObjectiveSet = useMemo(
    () => new Set(userState.completedObjectiveIds),
    [userState.completedObjectiveIds],
  );
  const dismissedMailSet = useMemo(
    () => new Set(userState.dismissedMailIds),
    [userState.dismissedMailIds],
  );
  const inboxSummary = useMemo(
    () => summarizeMailInbox(logInsights?.mails ?? [], dismissedMailSet, clockNowMs),
    [logInsights?.mails, dismissedMailSet, clockNowMs],
  );
  const currentDetailTaskId =
    questDetailHistory.length > 0
      ? questDetailHistory[questDetailHistory.length - 1]
      : null;
  const questDetailTask =
    currentDetailTaskId && dataset
      ? dataset.tasksById[currentDetailTaskId] ?? null
      : null;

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

  const globalNeededSummary = useMemo(() => {
    if (!dataset) return null;
    return aggregateNeededItems({
      tasks: dataset.tasks,
      hideoutStations: dataset.hideoutStations,
      neededItemsById: dataset.neededItemsById,
      completedQuestIds: new Set(userState.completedQuestIds),
      completedObjectiveIds: completedObjectiveSet,
      hideoutLevels: userState.hideoutLevels,
      options: {
        kappaOnly: false,
        includePlantAndMark: true,
        includeOptional: false,
      },
    });
  }, [dataset, userState.completedQuestIds, completedObjectiveSet, userState.hideoutLevels]);

  const remainingUniqueItemCount = globalNeededSummary?.stats.uniqueItemCount ?? 0;

  const neededAggById = useMemo<Record<string, AggregatedNeededItem>>(() => {
    const rec: Record<string, AggregatedNeededItem> = {};
    if (!globalNeededSummary) return rec;
    for (const entry of globalNeededSummary.items) {
      rec[entry.item.id] = entry;
    }
    for (const cur of globalNeededSummary.currencies) {
      rec[cur.item.id] = cur;
    }
    return rec;
  }, [globalNeededSummary]);

  const hasIntelCenterLv3 = useMemo(() => {
    if (!dataset) return false;
    const intel = dataset.hideoutStations.find(
      (s) => s.normalizedName === "intelligence-center",
    );
    return intel ? (userState.hideoutLevels[intel.id] ?? 0) >= 3 : false;
  }, [dataset, userState.hideoutLevels]);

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

  const activeTimers = userState.hideoutTimers.filter((t) => t.endsAtMs > clockNowMs);
  const finishedTimers = userState.hideoutTimers.filter((t) => t.endsAtMs <= clockNowMs);
  const nextTimerEndsAtMs =
    activeTimers.length > 0
      ? Math.min(...activeTimers.map((t) => t.endsAtMs))
      : null;

  return (
    <div className="app-shell">
      <TopNav
        activeView={activeView}
        selectedMap={selectedMap}
        marketMode={marketMode}
        activeQuestCount={activeTasks.length}
        remainingItemCount={remainingUniqueItemCount}
        completedQuestCount={userState.completedQuestIds.length}
        totalQuestCount={dataset.tasks.length}
        locationTrackingActive={
          userState.locationTracker.enabled &&
          (isTauriRuntime() ? Boolean(watcherStatus?.watching) : Boolean(browserDirName || userState.locationTracker.screenshotDir.trim()))
        }
        logWatcherActive={
          (userState.questLogSync.enabled ||
            userState.questLogSync.autoSwitchMap ||
            userState.questLogSync.expiryAlertsEnabled ||
            userState.questLogSync.autoSwitchProfileByLog ||
            userState.questLogSync.raidTimerEnabled ||
            userState.questLogSync.liveTradeAlertsEnabled) &&
          isTauriRuntime() &&
          Boolean(questLogWatcherStatus?.watching)
        }
        hasPlayerLocation={Boolean(playerLocation)}
        expiryAlertsEnabled={userState.questLogSync.expiryAlertsEnabled}
        activeMailCount={inboxSummary.activeCount}
        urgentMailCount={inboxSummary.urgentCount}
        raidCount={logInsights?.raids.length ?? 0}
        liveRaid={liveRaid}
        clockNowMs={clockNowMs}
        activeTimerCount={activeTimers.length}
        finishedTimerCount={finishedTimers.length}
        nextTimerEndsAtMs={nextTimerEndsAtMs}
        updateState={updateState}
        onSelectView={(v) => setActiveView(v)}
        onBackToSelector={() => {
          setActiveView("maps");
          setSelectedMapKey(null);
          setFocusedTaskId(null);
          setFocusRequest(null);
          setCutawayModalState({ open: false });
        }}
        onChangeMarketMode={handleChangeMarketMode}
        onDismissLiveRaid={() => setLiveRaid(null)}
        onOpenTimersModal={() => setTimersModalOpen(true)}
        onOpenQuestDrawer={() => setQuestDrawerOpen(true)}
        onOpenExpiryInbox={() => setExpiryInboxOpen(true)}
        onOpenSettings={() => {
          setSettingsTab("location");
          setSettingsOpen(true);
        }}
        onOpenUpdates={() => {
          setSettingsTab("updates");
          setSettingsOpen(true);
        }}
      />

      {activeView === "history" ? (
        <HistoryView
          insights={logInsights}
          loading={logInsightsLoading}
          error={logInsightsError}
          logsDir={userState.questLogSync.logsDir}
          mapsConfig={dataset.mapsConfig}
          itemsLookupById={dataset.itemsLookupById}
          neededItemsById={dataset.neededItemsById}
          onRefreshFromDisk={() => void handleRefreshLogInsights()}
          onUploadLogFiles={(files) => void handleParseUploadedQuestLogs(files)}
          onOpenMap={(mk) => {
            setActiveView("maps");
            setSelectedMapKey(mk);
            setFocusedTaskId(null);
            setFocusRequest(null);
            setCutawayModalState({ open: false });
          }}
          onOpenLogSettings={() => {
            setSettingsTab("questLogs");
            setSettingsOpen(true);
          }}
        />
      ) : activeView === "items" ? (
        <NeededItemsView
          tasks={dataset.tasks}
          hideoutStations={dataset.hideoutStations}
          neededItemsById={dataset.neededItemsById}
          completedQuestIds={userState.completedQuestIds}
          completedObjectiveSet={completedObjectiveSet}
          hideoutLevels={userState.hideoutLevels}
          marketMode={marketMode}
          marketSnapshot={marketSnapshot?.mode === marketMode ? marketSnapshot : null}
          marketLoading={marketLoading}
          hasIntelCenterLv3={hasIntelCenterLv3}
          tradersById={dataset.tradersById}
          onChangeMarketMode={handleChangeMarketMode}
          onRefreshMarket={() => void refreshMarket(marketMode, true)}
          onOpenMarketView={() => setActiveView("market")}
          onCompleteQuest={handleCompleteQuest}
          onToggleObjective={handleToggleObjective}
          onSetHideoutLevel={handleSetHideoutLevel}
          onOpenProgressView={(subTab) => {
            setProgressInitialTab(subTab);
            setActiveView("progress");
          }}
          onOpenQuestDetail={handleOpenQuestDetail}
          onOpenItemDetail={handleOpenItemDetail}
        />
      ) : activeView === "arsenal" ? (
        <ArsenalView
          marketMode={marketMode}
          arsenal={arsenalDataset?.mode === marketMode ? arsenalDataset : null}
          loading={arsenalLoading}
          error={arsenalError}
          tradersById={dataset.tradersById}
          onChangeMarketMode={handleChangeMarketMode}
          onRefresh={() => void refreshArsenal(marketMode, true)}
          onOpenItemDetail={handleOpenItemDetail}
        />
      ) : activeView === "economy" ? (
        <EconomyToolsView
          marketMode={marketMode}
          snapshot={marketSnapshot?.mode === marketMode ? marketSnapshot : null}
          catalog={economyCatalog?.mode === marketMode ? economyCatalog : null}
          loading={marketLoading || economyLoading}
          error={economyError || marketError}
          hasIntelCenterLv3={hasIntelCenterLv3}
          hideoutById={dataset.hideoutById}
          hideoutLevels={userState.hideoutLevels}
          tradersById={dataset.tradersById}
          tasksById={dataset.tasksById}
          neededAggById={neededAggById}
          completedQuestIds={userState.completedQuestIds}
          usedCultistRecipeIds={userState.usedCultistRecipeIds}
          activeTimerCount={activeTimers.length + finishedTimers.length}
          onChangeMarketMode={handleChangeMarketMode}
          onRefresh={() => {
            void refreshMarket(marketMode, true);
            void refreshEconomyCatalog(marketMode, true);
          }}
          onOpenQuestDetail={handleOpenQuestDetail}
          onOpenItemDetail={handleOpenItemDetail}
          onStartTimer={handleAddHideoutTimer}
          onOpenTimersModal={() => setTimersModalOpen(true)}
          onToggleCultistRecipeUsed={handleToggleCultistRecipeUsed}
        />
      ) : activeView === "market" ? (
        <FleaMarketView
          marketMode={marketMode}
          snapshot={marketSnapshot?.mode === marketMode ? marketSnapshot : null}
          loading={marketLoading}
          error={marketError}
          autoRefresh={marketAutoRefresh}
          hasIntelCenterLv3={hasIntelCenterLv3}
          tradersById={dataset.tradersById}
          neededItemsById={dataset.neededItemsById}
          neededAggById={neededAggById}
          onChangeMarketMode={handleChangeMarketMode}
          onToggleAutoRefresh={setMarketAutoRefresh}
          onRefresh={() => void refreshMarket(marketMode, true)}
          onCompleteQuest={handleCompleteQuest}
          onSetHideoutLevel={handleSetHideoutLevel}
          onOpenQuestDetail={handleOpenQuestDetail}
          onOpenItemDetail={handleOpenItemDetail}
        />
      ) : activeView === "progress" ? (
        <ProgressView
          initialTab={progressInitialTab}
          tasks={dataset.tasks}
          tasksById={dataset.tasksById}
          traders={dataset.traders}
          tradersById={dataset.tradersById}
          mapsConfig={dataset.mapsConfig}
          hideoutStations={dataset.hideoutStations}
          neededItemsById={dataset.neededItemsById}
          activeQuestIds={userState.activeQuestIds}
          completedQuestIds={userState.completedQuestIds}
          hideoutLevels={userState.hideoutLevels}
          onToggleActiveQuest={handleToggleQuest}
          onToggleCompletedQuest={handleToggleCompletedQuest}
          onCompleteQuestWithPrereqs={handleCompleteQuestWithPrereqs}
          onCompleteQuestIds={handleCompleteQuestIds}
          onResetCompletedQuests={handleResetCompletedQuests}
          onSetHideoutLevel={handleSetHideoutLevel}
          onResetHideoutLevels={handleResetHideoutLevels}
          onOpenQuestDetail={handleOpenQuestDetail}
          onOpenQuestLogSettings={() => {
            setSettingsTab("questLogs");
            setSettingsOpen(true);
          }}
        />
      ) : !selectedMap ? (
        <main className="selector-page">
          <div className="selector-inner">
            <ActiveQuestBar
              tasks={dataset.tasks}
              tasksById={dataset.tasksById}
              traders={dataset.traders}
              mapsConfig={dataset.mapsConfig}
              activeQuestIds={userState.activeQuestIds}
              completedQuestIds={userState.completedQuestIds}
              completedObjectiveSet={completedObjectiveSet}
              onToggleQuest={handleToggleQuest}
              onCompleteQuest={handleCompleteQuest}
              onAddQuestIds={handleAddQuestIds}
              onClearQuests={handleClearQuests}
              onOpenQuestDetail={handleOpenQuestDetail}
            />

            <MapSelectorGrid
              canonicalMaps={dataset.canonicalMaps}
              interiors={dataset.interiors}
              activeTasks={activeTasks}
              completedObjectiveSet={completedObjectiveSet}
              onSelectMap={(mk) => {
                setActiveView("maps");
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
              completedObjectiveSet={completedObjectiveSet}
              mapsConfig={dataset.mapsConfig}
              hiddenTaskIds={hiddenTaskIds}
              focusedTaskId={focusedTaskId}
              focusedTaskNonce={focusedTaskNonce}
              interiorSpec={selectedMapInterior}
              marketItemsById={
                marketSnapshot?.mode === marketMode ? marketSnapshot.itemsById : undefined
              }
              onToggleQuest={handleToggleQuest}
              onToggleObjective={handleToggleObjective}
              onCompleteQuest={handleCompleteQuest}
              onToggleTaskVisibility={handleToggleTaskVisibility}
              onFocusLocation={handleFocusLocation}
              onOpenQuestDetail={handleOpenQuestDetail}
              onOpenItemDetail={handleOpenItemDetail}
            />
          )}

          <MapViewer
            key={selectedMap.canonicalMapKey}
            mapConfig={selectedMap}
            mapPoi={selectedMapPoi}
            interiorSpec={selectedMapInterior}
            mapActiveTasks={mapActiveTasks}
            completedObjectiveSet={completedObjectiveSet}
            hiddenTaskIds={hiddenTaskIds}
            overlays={userState.overlays}
            gameMode={userState.gameMode}
            onUpdateOverlays={handleUpdateOverlays}
            onToggleObjective={handleToggleObjective}
            sidebarOpen={sidebarOpen}
            onToggleSidebar={() => setSidebarOpen((v) => !v)}
            focusRequest={focusRequest}
            onSelectFocusedTask={handleSelectFocusedTask}
            onOpenCutawayModal={(refId) => setCutawayModalState({ open: true, refId })}
            playerLocation={playerLocation}
            playerTrail={playerTrail}
            playerLocationNonce={playerLocationNonce}
            locationTracker={userState.locationTracker}
            onClearPlayerLocation={handleClearPlayerLocation}
            onOpenSettings={() => {
              setSettingsTab("location");
              setSettingsOpen(true);
            }}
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
              completedQuestIds={userState.completedQuestIds}
              completedObjectiveSet={completedObjectiveSet}
              onToggleQuest={handleToggleQuest}
              onCompleteQuest={handleCompleteQuest}
              onAddQuestIds={handleAddQuestIds}
              onClearQuests={handleClearQuests}
              onOpenQuestDetail={handleOpenQuestDetail}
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
        initialTab={settingsTab}
        locationTracker={userState.locationTracker}
        overlays={userState.overlays}
        questLogSync={userState.questLogSync}
        watcherStatus={watcherStatus}
        watcherError={watcherError}
        questLogWatcherStatus={questLogWatcherStatus}
        questLogWatcherError={questLogWatcherError}
        recentQuestLogEvents={recentQuestLogEvents}
        lastQuestScanSummary={lastQuestScanSummary}
        logInsights={logInsights}
        dismissedMailIds={dismissedMailSet}
        tasksById={dataset.tasksById}
        browserDirName={browserDirName}
        supportsBrowserDirPicker={supportsBrowserDirPicker}
        playerLocation={playerLocation}
        activeMapConfig={selectedMap}
        activeMapInterior={selectedMapInterior}
        updateState={updateState}
        onClose={() => setSettingsOpen(false)}
        onUpdateLocationTracker={handleUpdateLocationTracker}
        onUpdateOverlays={handleUpdateOverlays}
        onUpdateQuestLogSync={handleUpdateQuestLogSync}
        onScanLatest={handleScanLatestScreenshot}
        onFillDefaultPath={handleFillDefaultScreenshotPath}
        onFillDefaultQuestLogsDir={handleFillDefaultQuestLogsDir}
        onScanQuestLogs={handleScanQuestLogs}
        onParseUploadedQuestLogs={handleParseUploadedQuestLogs}
        onApplyQuestLogScan={handleApplyQuestLogScan}
        onOpenQuestDetail={handleOpenQuestDetail}
        onOpenHistory={() => setActiveView("history")}
        onOpenExpiryInbox={() => setExpiryInboxOpen(true)}
        onConnectBrowserDir={handleConnectBrowserDir}
        onDisconnectBrowserDir={handleDisconnectBrowserDir}
        onApplyParsedLocation={handleIncomingPlayerLocation}
        onClearPlayerLocation={handleClearPlayerLocation}
        onCheckForUpdates={() => void handleCheckForUpdates(false)}
        onInstallUpdate={() => void handleInstallUpdate()}
      />

      <ExpiryInboxModal
        isOpen={expiryInboxOpen}
        mails={logInsights?.mails ?? []}
        dismissedIds={dismissedMailSet}
        itemsLookupById={dataset.itemsLookupById}
        neededItemsById={dataset.neededItemsById}
        tradersById={dataset.tradersById}
        tasksById={dataset.tasksById}
        mapsConfig={dataset.mapsConfig}
        logsDir={userState.questLogSync.logsDir}
        loading={logInsightsLoading}
        onClose={() => setExpiryInboxOpen(false)}
        onDismissIds={handleDismissMailIds}
        onRestoreIds={handleRestoreMailIds}
        onClearDismissed={handleClearDismissedMails}
        onRefreshFromDisk={() => void handleRefreshLogInsights()}
        onUploadLogFiles={(files) => void handleParseUploadedQuestLogs(files)}
        onOpenQuestDetail={(taskId) => {
          setExpiryInboxOpen(false);
          handleOpenQuestDetail(taskId);
        }}
        onOpenLogSettings={() => {
          setSettingsTab("questLogs");
          setSettingsOpen(true);
        }}
      />

      <HideoutTimersModal
        isOpen={timersModalOpen}
        timers={userState.hideoutTimers}
        marketMode={marketMode}
        onClose={() => setTimersModalOpen(false)}
        onAddTimer={handleAddHideoutTimer}
        onRemoveTimer={handleRemoveHideoutTimer}
        onClearFinished={handleClearFinishedTimers}
      />

      {(autoSwitchToast || toasts.length > 0) && (
        <div className="toast-stack" role="status" aria-live="polite">
          {autoSwitchToast && (
            <div className="auto-switch-toast">
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--text-0)" }}>
                  {autoSwitchToast.isTransit ? "트랜짓 맵 자동 전환" : "레이드 맵 자동 전환"}:{" "}
                  <span style={{ color: "var(--pmc)" }}>{autoSwitchToast.mapNameKo}</span>
                </div>
                <div style={{ fontSize: 11, color: "var(--text-1)" }}>
                  {autoSwitchToast.raidMode === "Online" ? "온라인 매칭" : "로컬 세션"} 감지됨
                </div>
              </div>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setAutoSwitchToast(null)}
                aria-label="알림 닫기"
              >
                <X size={13} />
              </button>
            </div>
          )}
          {toasts.map((t) => (
            <div key={t.id} className={`auto-switch-toast toast-${t.tone}`}>
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 800, color: "var(--text-0)" }}>
                  {t.title}
                </div>
                {t.detail && (
                  <div style={{ fontSize: 11, color: "var(--text-1)" }}>{t.detail}</div>
                )}
              </div>
              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                aria-label="알림 닫기"
              >
                <X size={13} />
              </button>
            </div>
          ))}
        </div>
      )}

      <QuestDetailModal
        task={questDetailTask}
        meta={questDetailTask ? taskMetaById[questDetailTask.id] ?? null : null}
        tasksById={dataset.tasksById}
        tradersById={dataset.tradersById}
        mapsConfig={dataset.mapsConfig}
        neededItemsById={dataset.neededItemsById}
        isActive={Boolean(questDetailTask && activeQuestSet.has(questDetailTask.id))}
        isCompleted={Boolean(questDetailTask && completedQuestSet.has(questDetailTask.id))}
        completedSet={completedQuestSet}
        completedObjectiveSet={completedObjectiveSet}
        canGoBack={questDetailHistory.length > 1}
        onGoBack={handleBackQuestDetail}
        onNavigateQuest={handleNavigateQuestDetail}
        onClose={handleCloseQuestDetail}
        onToggleActiveQuest={handleToggleQuest}
        onToggleCompletedQuest={handleToggleCompletedQuest}
        onToggleObjective={handleToggleObjective}
        onSetObjectivesCompleted={handleSetObjectivesCompleted}
        onCompleteQuestWithPrereqs={handleCompleteQuestWithPrereqs}
        onOpenMap={handleOpenMapForQuest}
      />

      <ItemDetailModal
        itemId={activeItemDetailId}
        marketMode={marketMode}
        snapshot={marketSnapshot?.mode === marketMode ? marketSnapshot : null}
        arsenal={arsenalDataset?.mode === marketMode ? arsenalDataset : null}
        hasIntelCenterLv3={hasIntelCenterLv3}
        tradersById={dataset.tradersById}
        tasksById={dataset.tasksById}
        neededItemsById={dataset.neededItemsById}
        itemsLookupById={dataset.itemsLookupById}
        neededAggById={neededAggById}
        canGoBack={itemDetailHistory.length > 1}
        onGoBack={handleBackItemDetail}
        onClose={handleCloseItemDetail}
        onOpenItemDetail={handleOpenItemDetail}
        onOpenQuestDetail={(taskId) => {
          setItemDetailHistory([]);
          handleOpenQuestDetail(taskId);
        }}
        onCompleteQuest={handleCompleteQuest}
        onSetHideoutLevel={handleSetHideoutLevel}
      />
    </div>
  );
}
