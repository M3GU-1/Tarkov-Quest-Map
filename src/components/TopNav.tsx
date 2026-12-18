import {
  ArrowLeft,
  Bell,
  CheckSquare,
  Crosshair,
  Download,
  History,
  ListChecks,
  Map as MapIcon,
  Package,
  Settings,
  TrendingUp,
} from "lucide-react";
import type { MapConfigEntry, MarketGameMode } from "../types/tarkov";
import type { AppUpdateState } from "../lib/updater";

export type AppView = "maps" | "items" | "market" | "progress" | "history";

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
  updateState: AppUpdateState;
  onSelectView: (view: AppView) => void;
  onBackToSelector: () => void;
  onOpenQuestDrawer: () => void;
  onOpenExpiryInbox: () => void;
  onOpenSettings: () => void;
  onOpenUpdates: () => void;
}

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
  updateState,
  onSelectView,
  onBackToSelector,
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
            <span className={`nav-sub-pill mode-${marketMode}`}>
              {marketMode === "pve" ? "PVE" : "PVP"}
            </span>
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
