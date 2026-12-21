import {
  ArrowLeft,
  Bell,
  CheckSquare,
  Crosshair,
  Download,
  Hammer,
  History,
  ListChecks,
  Map as MapIcon,
  Package,
  Radio,
  Settings,
  Shield,
  Timer,
  TrendingUp,
  X,
} from "lucide-react";
import type { MapConfigEntry, MarketGameMode } from "../types/tarkov";
import type { AppUpdateState } from "../lib/updater";
import { formatTimerCountdown } from "./HideoutTimersModal";

export type AppView = "maps" | "items" | "market" | "economy" | "arsenal" | "progress" | "history";

export interface LiveRaidBadgeState {
  phase: "matching" | "loading" | "matched" | "deployed";
  mapNameKo?: string;
  timeVariant?: string | null;
  startedAtMs?: number | null;
  deployedAtMs?: number | null;
}

interface TopNavProps {
  activeView: AppView;
  selectedMap: MapConfigEntry | null;
  marketMode: MarketGameMode;
  activeQuestCount: number;
  remainingItemCount: number;
  completedQuestCount: number;
  totalQuestCount: number;
  locationTrackingActive: boolean;
  logWatcherActive: boolean;
  hasPlayerLocation: boolean;
  expiryAlertsEnabled: boolean;
  activeMailCount: number;
  urgentMailCount: number;
  raidCount: number;
  liveRaid: LiveRaidBadgeState | null;
  clockNowMs: number;
  activeTimerCount: number;
  finishedTimerCount: number;
  nextTimerEndsAtMs: number | null;
  updateState: AppUpdateState;
  onSelectView: (view: AppView) => void;
  onBackToSelector: () => void;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onDismissLiveRaid: () => void;
  onOpenTimersModal: () => void;
  onOpenQuestDrawer: () => void;
  onOpenExpiryInbox: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
}

const RUN_THROUGH_MS = 7 * 60 * 1000;

export function TopNav({
  activeView,
  selectedMap,
  marketMode,
  activeQuestCount,
  remainingItemCount,
  completedQuestCount,
  totalQuestCount,
  locationTrackingActive,
  logWatcherActive,
  hasPlayerLocation,
  expiryAlertsEnabled,
  activeMailCount,
  urgentMailCount,
  raidCount,
  liveRaid,
  clockNowMs,
  activeTimerCount,
  finishedTimerCount,
  nextTimerEndsAtMs,
  updateState,
  onSelectView,
  onBackToSelector,
  onChangeMarketMode,
  onDismissLiveRaid,
  onOpenTimersModal,
  onOpenQuestDrawer,
  onOpenExpiryInbox,
  onOpenSettings,
  onOpenUpdates,
}: TopNavProps) {
  const showUpdatePill =
    updateState.status === "available" ||
    updateState.status === "downloading" ||
    updateState.status === "installing";

  const hasLiveActivity = locationTrackingActive || logWatcherActive;

  let raidPillLabel = "";
  let raidPillSub = "";
  let raidSafe = false;
  if (liveRaid) {
    const mapPrefix = liveRaid.mapNameKo ? `${liveRaid.mapNameKo} · ` : "";
    const tvTag =
      liveRaid.timeVariant === "PAST"
        ? " (과거)"
        : liveRaid.timeVariant === "CURR"
          ? " (현재)"
          : "";
    if (liveRaid.phase === "matching") {
      raidPillLabel = `${mapPrefix}매칭 중${tvTag}`;
    } else if (liveRaid.phase === "loading") {
      raidPillLabel = `${mapPrefix}로딩 중${tvTag}`;
    } else if (liveRaid.phase === "matched") {
      raidPillLabel = `${mapPrefix}매칭 완료!`;
    } else if (liveRaid.phase === "deployed" && liveRaid.deployedAtMs) {
      const elapsedMs = Math.max(0, clockNowMs - liveRaid.deployedAtMs);
      const elapsedSec = Math.floor(elapsedMs / 1000);
      const mm = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
      const ss = String(elapsedSec % 60).padStart(2, "0");
      raidPillLabel = `${mapPrefix}${mm}:${ss}`;
      const runRemMs = RUN_THROUGH_MS - elapsedMs;
      if (runRemMs > 0) {
        const rs = Math.ceil(runRemMs / 1000);
        raidPillSub = `런스루 ${Math.floor(rs / 60)}:${String(rs % 60).padStart(2, "0")}`;
      } else {
        raidSafe = true;
        raidPillSub = "생존 ✓";
      }
    }
  }

  return (
    <header className="top-nav">
      <div className="top-nav-left">
        <button
          type="button"
          className="brand-btn"
          onClick={onBackToSelector}
          title="맵 선택 화면으로 이동"
        >
          <span className="brand-mark">
            <Crosshair size={16} />
          </span>
          <span className="brand-title">TARKOV QUEST MAP</span>
          <span className="brand-badge">EFT 1.0+</span>
        </button>

        <span className="nav-divider" />

        <nav className="primary-nav-tabs" aria-label="주요 화면">
          <button
            type="button"
            className={`nav-pill-btn ${activeView === "maps" ? "active" : ""}`}
            onClick={onBackToSelector}
          >
            {activeView === "maps" && selectedMap ? (
              <ArrowLeft size={14} />
            ) : (
              <MapIcon size={14} />
            )}
            <span>맵 선택</span>
          </button>

          <button
            type="button"
            className={`nav-pill-btn ${activeView === "progress" ? "active" : ""}`}
            onClick={() => onSelectView("progress")}
          >
            <CheckSquare size={14} />
            <span>진행도</span>
            <span className="nav-sub-pill">
              {completedQuestCount}/{totalQuestCount}
            </span>
          </button>

          <button
            type="button"
            className={`nav-pill-btn ${activeView === "items" ? "active" : ""}`}
            onClick={() => onSelectView("items")}
          >
            <Package size={14} />
            <span>필요 아이템</span>
            <span className="nav-sub-pill">{remainingItemCount}</span>
          </button>

          <button
            type="button"
            className={`nav-pill-btn ${activeView === "market" ? "active" : ""}`}
            onClick={() => onSelectView("market")}
          >
            <TrendingUp size={14} />
            <span>플리 시세</span>
          </button>

          <button
            type="button"
            className={`nav-pill-btn ${activeView === "economy" ? "active" : ""}`}
            onClick={() => onSelectView("economy")}
          >
            <Hammer size={14} />
            <span>제작·바터</span>
          </button>

          <button
            type="button"
            className={`nav-pill-btn ${activeView === "arsenal" ? "active" : ""}`}
            onClick={() => onSelectView("arsenal")}
          >
            <Shield size={14} />
            <span>탄약·파츠</span>
          </button>
        </nav>

        {activeView === "maps" && selectedMap && (
          <div className="nav-breadcrumb">
            <span style={{ color: "var(--text-2)" }}>/</span>
            <span>{selectedMap.nameKo}</span>
            {selectedMap.nameKo !== selectedMap.nameEn && (
              <small>{selectedMap.nameEn}</small>
            )}
          </div>
        )}
      </div>

      <div className="top-nav-right">
        {liveRaid && (
          <div
            className={`live-raid-pill phase-${liveRaid.phase} ${raidSafe ? "is-safe" : ""}`}
            role="status"
            title="인앱 레이드 상태 타이머 (클릭하지 않아도 로그에서 자동 갱신)"
          >
            <Radio size={12} />
            <span>{raidPillLabel}</span>
            {raidPillSub && <small>{raidPillSub}</small>}
            <button
              type="button"
              className="live-raid-dismiss"
              onClick={onDismissLiveRaid}
              aria-label="레이드 상태 닫기"
            >
              <X size={11} />
            </button>
          </div>
        )}

        <div className="nav-mode-switch" role="group" aria-label="프로필 모드 전환">
          <button
            type="button"
            className={`nav-mode-btn ${marketMode === "regular" ? "active pvp" : ""}`}
            onClick={() => onChangeMarketMode("regular")}
            title="PVP 프로필 (진행도 · 시세 분리)"
          >
            PVP
          </button>
          <button
            type="button"
            className={`nav-mode-btn ${marketMode === "pve" ? "active pve" : ""}`}
            onClick={() => onChangeMarketMode("pve")}
            title="PVE 프로필 (진행도 · 시세 분리)"
          >
            PVE
          </button>
        </div>

        <button
          type="button"
          className={`nav-pill-btn timer-trigger ${finishedTimerCount > 0 ? "is-done" : ""}`}
          onClick={onOpenTimersModal}
          title="하이드아웃 수동 타이머 (컬티스트 서클 · 스캐브 케이스 · 제작)"
        >
          <Timer size={14} />
          {finishedTimerCount > 0 ? (
            <span className="nav-sub-pill urgent">완료 {finishedTimerCount}</span>
          ) : activeTimerCount > 0 && nextTimerEndsAtMs ? (
            <span className="nav-sub-pill">{formatTimerCountdown(nextTimerEndsAtMs - clockNowMs)}</span>
          ) : (
            <span className="nav-btn-label-opt">타이머</span>
          )}
        </button>

        {showUpdatePill && (
          <button
            type="button"
            className="update-nav-btn"
            onClick={onOpenUpdates}
            title={`새 버전 v${updateState.availableVersion ?? ""} 업데이트 가능`}
          >
            <Download size={14} />
            <span>
              {updateState.status === "downloading"
                ? `업데이트 ${updateState.progressPercent ?? 0}%`
                : updateState.status === "installing"
                  ? "설치 중..."
                  : `업데이트 v${updateState.availableVersion}`}
            </span>
          </button>
        )}

        <button
          type="button"
          className="active-quest-trigger"
          onClick={onOpenQuestDrawer}
        >
          <ListChecks size={15} />
          <span>활성 퀘스트</span>
          <span className="count-pill">{activeQuestCount}</span>
        </button>

        {expiryAlertsEnabled && (
          <button
            type="button"
            className={`nav-pill-btn expiry-trigger ${urgentMailCount > 0 ? "urgent" : ""}`}
            onClick={onOpenExpiryInbox}
            title={
              urgentMailCount > 0
                ? `우편 만료 알림함 · 24시간 내 만료 임박 ${urgentMailCount}건`
                : `우편 만료 알림함 · 수령 대기 ${activeMailCount}건`
            }
          >
            <Bell size={15} />
            <span>만료 알림</span>
            {activeMailCount > 0 && (
              <span className={`nav-sub-pill ${urgentMailCount > 0 ? "urgent" : ""}`}>
                {activeMailCount}
              </span>
            )}
          </button>
        )}

        <button
          type="button"
          className={`nav-pill-btn settings-trigger ${hasLiveActivity ? "tracking" : ""}`}
          onClick={onOpenSettings}
          title={
            locationTrackingActive || logWatcherActive
              ? "설정 · 실시간 위치/로그 감시 중"
              : hasPlayerLocation
                ? "설정 · 내 위치 표시 중"
                : "설정 · 위치 추적 · 로그 연동 · 업데이트"
          }
        >
          <Settings size={15} />
          <span>설정</span>
          {(hasLiveActivity || hasPlayerLocation) && (
            <span
              className={`nav-live-dot ${hasLiveActivity ? "live" : "pinned"}`}
              aria-hidden="true"
            />
          )}
        </button>

        <button
          type="button"
          className={`nav-pill-btn history-trigger ${activeView === "history" ? "active" : ""}`}
          onClick={() => onSelectView("history")}
          title="레이드 히스토리 및 통계"
        >
          <History size={15} />
          <span>History</span>
          {raidCount > 0 && <span className="nav-sub-pill">{raidCount}</span>}
        </button>
      </div>
    </header>
  );
}
