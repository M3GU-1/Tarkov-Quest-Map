import { invoke } from "@tauri-apps/api/core";
import type {
  EftLogInsightsResult,
  LocationTrackerSettings,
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
};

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

function normalizeUserState(raw: Partial<UserState> | null | undefined): UserState {
  if (!raw || typeof raw !== "object") {
    return {
      ...DEFAULT_USER_STATE,
      overlays: { ...DEFAULT_OVERLAYS },
      locationTracker: { ...DEFAULT_LOCATION_TRACKER },
      hideoutLevels: {},
      questLogSync: { ...DEFAULT_QUEST_LOG_SYNC },
      dismissedMailIds: [],
    };
  }
  return {
    activeQuestIds: Array.isArray(raw.activeQuestIds) ? raw.activeQuestIds : [],
    completedQuestIds: Array.isArray(raw.completedQuestIds) ? raw.completedQuestIds : [],
    completedObjectiveIds: Array.isArray(raw.completedObjectiveIds)
      ? raw.completedObjectiveIds
      : [],
    gameMode: typeof raw.gameMode === "string" && raw.gameMode ? raw.gameMode : "regular",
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
    hideoutLevels: normalizeHideoutLevels(raw.hideoutLevels),
    questLogSync: {
      ...DEFAULT_QUEST_LOG_SYNC,
      ...(raw.questLogSync && typeof raw.questLogSync === "object" ? raw.questLogSync : {}),
    },
    dismissedMailIds: normalizeDismissedMailIds(raw.dismissedMailIds),
  };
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
        Boolean(local.questLogSync.logsDir))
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
