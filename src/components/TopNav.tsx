import { ArrowLeft, Crosshair, ListChecks, Map as MapIcon, Settings } from "lucide-react";
import type { MapConfigEntry } from "../types/tarkov";
import { isTauriRuntime } from "../lib/persistence";

interface TopNavProps {
  selectedMap: MapConfigEntry | null;
  activeQuestCount: number;
  locationTrackingActive: boolean;
  hasPlayerLocation: boolean;
  onBackToSelector: () => void;
  onOpenQuestDrawer: () => void;
  onOpenSettings: () => void;
}

export function TopNav({
  selectedMap,
  activeQuestCount,
  locationTrackingActive,
  hasPlayerLocation,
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

        <button
          type="button"
          className={`nav-pill-btn ${selectedMap === null ? "active" : ""}`}
          onClick={onBackToSelector}
        >
          {selectedMap ? <ArrowLeft size={14} /> : <MapIcon size={14} />}
          <span>맵 선택</span>
        </button>

        {selectedMap && (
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
