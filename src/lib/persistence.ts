import { invoke } from "@tauri-apps/api/core";
import type {
  EftLogInsightsResult,
  HideoutTimerEntry,
  LocationTrackerSettings,
  MarketGameMode,
  ModeProfileState,
  ModeProfiles,
  OverlaySettings,
  QuestLogSyncSettings,
  UserState,
} from "../types/tarkov";

const LOCAL_STORAGE_KEY = "tarkov_quest_map_state_v1";
const LOG_INSIGHTS_STORAGE_KEY = "tarkov_quest_map_log_insights_v1";

export const DEFAULT_OVERLAYS: OverlaySettings = {
  quests: true,
  pmcExtracts: true,
  scavExtracts: false,
  transits: false,
  btrStops: true,
  switches: true,
  locks: false,
  labels: true,
  hazards: false,
  pinLabels: true,
  pmcSpawns: false,
  scavSpawns: false,
  sniperScavSpawns: false,
  bossSpawns: false,
};

export const DEFAULT_LOCATION_TRACKER: LocationTrackerSettings = {
  enabled: false,
  screenshotDir: "",
  autoSwitchFloor: true,
  autoCenter: true,
  showTrail: true,
};

export const DEFAULT_QUEST_LOG_SYNC: QuestLogSyncSettings = {
  enabled: false,
  logsDir: "",
  autoAddStarted: true,
  autoCompleteFinished: true,
  autoCompletePrereqs: false,
  gameModeFilter: "all",
  autoSwitchMap: true,
  expiryAlertsEnabled: true,
  autoSwitchProfileByLog: true,
  raidTimerEnabled: true,
  liveTradeAlertsEnabled: true,
  audioAlertsEnabled: true,
  audioVolume: 70,
};

export function createEmptyProfileState(): ModeProfileState {
  return {
    activeQuestIds: [],
    completedQuestIds: [],
    completedObjectiveIds: [],
    hideoutLevels: {},
    dismissedMailIds: [],
    usedCultistRecipeIds: [],
  };
}

export const DEFAULT_USER_STATE: UserState = {
  activeQuestIds: [],
  completedQuestIds: [],
  completedObjectiveIds: [],
  gameMode: "regular",
  overlays: { ...DEFAULT_OVERLAYS },
  locationTracker: { ...DEFAULT_LOCATION_TRACKER },
  hideoutLevels: {},
  questLogSync: { ...DEFAULT_QUEST_LOG_SYNC },
  dismissedMailIds: [],
  usedCultistRecipeIds: [],
  profiles: {
    regular: createEmptyProfileState(),
    pve: createEmptyProfileState(),
  },
  hideoutTimers: [],
};

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function normalizeHideoutLevels(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "number" && Number.isFinite(v) && v > 0) {
      out[k] = Math.floor(v);
    }
  }
  return out;
}

function normalizeDismissedMailIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v === "string" && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function normalizeStringArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of raw) {
    if (typeof v === "string" && v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function isProfileEmpty(p: ModeProfileState): boolean {
  return (
    p.activeQuestIds.length === 0 &&
    p.completedQuestIds.length === 0 &&
    p.completedObjectiveIds.length === 0 &&
    Object.keys(p.hideoutLevels).length === 0 &&
    p.dismissedMailIds.length === 0 &&
    p.usedCultistRecipeIds.length === 0
  );
}

function normalizeProfileState(raw: Partial<ModeProfileState> | null | undefined): ModeProfileState {
  if (!raw || typeof raw !== "object") {
    return createEmptyProfileState();
  }
  return {
    activeQuestIds: normalizeStringArray(raw.activeQuestIds),
    completedQuestIds: normalizeStringArray(raw.completedQuestIds),
    completedObjectiveIds: normalizeStringArray(raw.completedObjectiveIds),
    hideoutLevels: normalizeHideoutLevels(raw.hideoutLevels),
    dismissedMailIds: normalizeDismissedMailIds(raw.dismissedMailIds),
    usedCultistRecipeIds: normalizeStringArray(raw.usedCultistRecipeIds),
  };
}

function normalizeHideoutTimers(raw: unknown): HideoutTimerEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: HideoutTimerEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const t = item as Partial<HideoutTimerEntry>;
    if (typeof t.id !== "string" || !t.id || seen.has(t.id)) continue;
    if (typeof t.endsAtMs !== "number" || !Number.isFinite(t.endsAtMs) || t.endsAtMs <= 0) {
      continue;
    }
    seen.add(t.id);
    out.push({
      id: t.id,
      kind: typeof t.kind === "string" && t.kind ? t.kind : "custom",
      label: typeof t.label === "string" ? t.label : "하이드아웃 타이머",
      stationNameKo: typeof t.stationNameKo === "string" ? t.stationNameKo : null,
      iconLink: typeof t.iconLink === "string" ? t.iconLink : null,
      startedAtMs:
        typeof t.startedAtMs === "number" && Number.isFinite(t.startedAtMs)
          ? t.startedAtMs
          : Date.now(),
      endsAtMs: t.endsAtMs,
      gameMode: t.gameMode === "pve" ? "pve" : "regular",
      notified: Boolean(t.notified),
    });
  }
  return out;
}

function applyProfileToRoot(
  base: Omit<
    UserState,
    | "activeQuestIds"
    | "completedQuestIds"
    | "completedObjectiveIds"
    | "hideoutLevels"
    | "dismissedMailIds"
    | "usedCultistRecipeIds"
    | "gameMode"
    | "profiles"
  >,
  mode: MarketGameMode,
  profiles: ModeProfiles,
): UserState {
  const active = profiles[mode];
  return {
    ...base,
    gameMode: mode,
    profiles,
    activeQuestIds: [...active.activeQuestIds],
    completedQuestIds: [...active.completedQuestIds],
    completedObjectiveIds: [...active.completedObjectiveIds],
    hideoutLevels: { ...active.hideoutLevels },
    dismissedMailIds: [...active.dismissedMailIds],
    usedCultistRecipeIds: [...active.usedCultistRecipeIds],
  };
}

export function switchUserProfileMode(state: UserState, nextMode: MarketGameMode): UserState {
  const prevMode: MarketGameMode = state.gameMode === "pve" ? "pve" : "regular";
  if (prevMode === nextMode) return state;
  const syncedProfiles: ModeProfiles = {
    regular: { ...state.profiles.regular },
    pve: { ...state.profiles.pve },
    [prevMode]: {
      activeQuestIds: [...state.activeQuestIds],
      completedQuestIds: [...state.completedQuestIds],
      completedObjectiveIds: [...state.completedObjectiveIds],
      hideoutLevels: { ...state.hideoutLevels },
      dismissedMailIds: [...state.dismissedMailIds],
      usedCultistRecipeIds: [...state.usedCultistRecipeIds],
    },
  };
  return applyProfileToRoot(
    {
      overlays: state.overlays,
      locationTracker: state.locationTracker,
      questLogSync: state.questLogSync,
      hideoutTimers: state.hideoutTimers,
    },
    nextMode,
    syncedProfiles,
  );
}

export function updateProfileSlice(
  state: UserState,
  targetMode: MarketGameMode,
  updater: (profile: ModeProfileState) => ModeProfileState,
): UserState {
  const activeMode: MarketGameMode = state.gameMode === "pve" ? "pve" : "regular";
  const currentTarget =
    targetMode === activeMode
      ? {
          activeQuestIds: state.activeQuestIds,
          completedQuestIds: state.completedQuestIds,
          completedObjectiveIds: state.completedObjectiveIds,
          hideoutLevels: state.hideoutLevels,
          dismissedMailIds: state.dismissedMailIds,
          usedCultistRecipeIds: state.usedCultistRecipeIds,
        }
      : state.profiles[targetMode];
  const updatedTarget = updater(currentTarget);
  if (updatedTarget === currentTarget) return state;

  const nextProfiles: ModeProfiles = {
    ...state.profiles,
    [targetMode]: updatedTarget,
  };
  return applyProfileToRoot(
    {
      overlays: state.overlays,
      locationTracker: state.locationTracker,
      questLogSync: state.questLogSync,
      hideoutTimers: state.hideoutTimers,
    },
    activeMode,
    nextProfiles,
  );
}

function normalizeUserState(raw: Partial<UserState> | null | undefined): UserState {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_USER_STATE,
      overlays: { ...DEFAULT_OVERLAYS },
      locationTracker: { ...DEFAULT_LOCATION_TRACKER },
      hideoutLevels: {},
      questLogSync: { ...DEFAULT_QUEST_LOG_SYNC },
      dismissedMailIds: [],
      usedCultistRecipeIds: [],
      profiles: {
        regular: createEmptyProfileState(),
        pve: createEmptyProfileState(),
      },
      hideoutTimers: [],
    };
  }
  const activeMode: MarketGameMode = raw.gameMode === "pve" ? "pve" : "regular";
  const legacySlice: ModeProfileState = {
    activeQuestIds: normalizeStringArray(raw.activeQuestIds),
    completedQuestIds: normalizeStringArray(raw.completedQuestIds),
    completedObjectiveIds: normalizeStringArray(raw.completedObjectiveIds),
    hideoutLevels: normalizeHideoutLevels(raw.hideoutLevels),
    dismissedMailIds: normalizeDismissedMailIds(raw.dismissedMailIds),
    usedCultistRecipeIds: normalizeStringArray(raw.usedCultistRecipeIds),
  };

  let profiles: ModeProfiles;
  if (raw.profiles && typeof raw.profiles === "object") {
    const reg = normalizeProfileState(raw.profiles.regular);
    const pve = normalizeProfileState(raw.profiles.pve);
    if (isProfileEmpty(reg) && isProfileEmpty(pve) && !isProfileEmpty(legacySlice)) {
      profiles = {
        regular: activeMode === "regular" ? legacySlice : reg,
        pve: activeMode === "pve" ? legacySlice : pve,
      };
    } else {
      profiles = { regular: reg, pve };
    }
  } else {
    profiles = {
      regular: activeMode === "regular" ? legacySlice : createEmptyProfileState(),
      pve: activeMode === "pve" ? legacySlice : createEmptyProfileState(),
    };
  }

  const rawSync: Partial<QuestLogSyncSettings> =
    raw.questLogSync && typeof raw.questLogSync === "object" ? raw.questLogSync : {};
  const audioVol =
    typeof rawSync.audioVolume === "number" && Number.isFinite(rawSync.audioVolume)
      ? Math.max(0, Math.min(100, Math.round(rawSync.audioVolume)))
      : DEFAULT_QUEST_LOG_SYNC.audioVolume;

  return applyProfileToRoot(
    {
      overlays: {
        ...DEFAULT_OVERLAYS,
        ...(raw.overlays && typeof raw.overlays === "object" ? raw.overlays : {}),
      },
      locationTracker: {
        ...DEFAULT_LOCATION_TRACKER,
        ...(raw.locationTracker && typeof raw.locationTracker === "object"
          ? raw.locationTracker
          : {}),
      },
      questLogSync: {
        ...DEFAULT_QUEST_LOG_SYNC,
        ...rawSync,
        audioVolume: audioVol,
      },
      hideoutTimers: normalizeHideoutTimers(raw.hideoutTimers),
    },
    activeMode,
    profiles,
  );
}

function readLocalState(): UserState {
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return normalizeUserState(null);
    return normalizeUserState(JSON.parse(raw) as Partial<UserState>);
  } catch {
    return normalizeUserState(null);
  }
}

export async function loadUserState(): Promise<UserState> {
  const local = readLocalState();
  if (!isTauriRuntime()) {
    return local;
  }
  try {
    const nativeState = await invoke<UserState>("load_user_state");
    const normalized = normalizeUserState(nativeState);
    if (
      normalized.activeQuestIds.length === 0 &&
      normalized.completedQuestIds.length === 0 &&
      normalized.completedObjectiveIds.length === 0 &&
      Object.keys(normalized.hideoutLevels).length === 0 &&
      !normalized.questLogSync.logsDir &&
      (local.activeQuestIds.length > 0 ||
        local.completedQuestIds.length > 0 ||
        local.completedObjectiveIds.length > 0 ||
        Object.keys(local.hideoutLevels).length > 0 ||
        Boolean(local.questLogSync.logsDir)) &&
      isProfileEmpty(normalized.profiles.regular) &&
      isProfileEmpty(normalized.profiles.pve)
    ) {
      return local;
    }
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
    return normalized;
  } catch (err) {
    console.warn("Failed to load state from Tauri backend, using localStorage:", err);
    return local;
  }
}

export async function saveUserState(state: UserState): Promise<void> {
  const normalized = normalizeUserState(state);
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(normalized));
  } catch (err) {
    console.warn("Failed to persist state to localStorage:", err);
  }
  if (!isTauriRuntime()) {
    return;
  }
  try {
    await invoke("save_user_state", { state: normalized });
  } catch (err) {
    console.warn("Failed to save state via Tauri backend:", err);
  }
}

export function loadLogInsightsCache(): EftLogInsightsResult | null {
  try {
    const raw = window.localStorage.getItem(LOG_INSIGHTS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<EftLogInsightsResult>;
    if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.raids) || !Array.isArray(parsed.mails)) {
      return null;
    }
    return {
      resolvedPath: typeof parsed.resolvedPath === "string" ? parsed.resolvedPath : "",
      sessionsScanned: typeof parsed.sessionsScanned === "number" ? parsed.sessionsScanned : 0,
      raids: parsed.raids,
      mails: parsed.mails,
      fleaRatings: Array.isArray(parsed.fleaRatings) ? parsed.fleaRatings : [],
      detectedModes: Array.isArray(parsed.detectedModes) ? parsed.detectedModes : [],
      latestRaidAt: typeof parsed.latestRaidAt === "string" ? parsed.latestRaidAt : null,
    };
  } catch {
    return null;
  }
}

export function saveLogInsightsCache(data: EftLogInsightsResult | null): void {
  try {
    if (!data) {
      window.localStorage.removeItem(LOG_INSIGHTS_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(LOG_INSIGHTS_STORAGE_KEY, JSON.stringify(data));
  } catch (err) {
    console.warn("Failed to persist log insights cache:", err);
  }
}
