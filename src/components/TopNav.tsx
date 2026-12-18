import {
  ArrowLeft,
  CheckSquare,
  Crosshair,
  ListChecks,
  Map as MapIcon,
  Package,
  Settings,
  TrendingUp,
} from "lucide-react";
import type { MapConfigEntry, MarketGameMode } from "../types/tarkov";
import { isTauriRuntime } from "../lib/persistence";

export type AppView = "maps" | "items" | "market" | "progress";

interface TopNavProps {
  activeView: AppView;
  selectedMap: MapConfigEntry | null;
  marketMode: MarketGameMode;
  activeQuestCount: number;
  remainingItemCount: number;
  completedQuestCount: number;
  totalQuestCount: number;
  locationTrackingActive: boolean;
  hasPlayerLocation: boolean;
  onSelectView: (view: AppView) => void;
  onBackToSelector: () => void;
  onOpenQuestDrawer: () => void;
  onOpenSettings: () => void;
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
  hasPlayerLocation,
  onSelectView,
  onBackToSelector,
  onOpenQuestDrawer,
  onOpenSettings,
}: TopNavProps) {
  const isTauri = isTauriRuntime();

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
        <button
          type="button"
          className="active-quest-trigger"
          onClick={onOpenQuestDrawer}
        >
          <ListChecks size={15} />
          <span>활성 퀘스트</span>
          <span className="count-pill">{activeQuestCount}</span>
        </button>

        <button
          type="button"
          className={`nav-pill-btn settings-trigger ${locationTrackingActive ? "tracking" : ""}`}
          onClick={onOpenSettings}
          title={
            locationTrackingActive
              ? "설정 · 내 위치 찾기 감시 중"
              : hasPlayerLocation
                ? "설정 · 내 위치 표시 중"
                : "설정 · 내 위치 찾기"
          }
        >
          <Settings size={15} />
          <span>설정</span>
          {(locationTrackingActive || hasPlayerLocation) && (
            <span
              className={`nav-live-dot ${locationTrackingActive ? "live" : "pinned"}`}
              aria-hidden="true"
            />
          )}
        </button>

        <span className="runtime-badge" title="실행 환경">
          {isTauri ? "Tauri Desktop" : "Web Preview"}
        </span>
      </div>
    </header>
  );
}
