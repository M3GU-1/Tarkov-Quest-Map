import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Flame,
  Plus,
  RotateCcw,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import type { HideoutTimerEntry, MarketGameMode } from "../types/tarkov";

interface HideoutTimersModalProps {
  isOpen: boolean;
  timers: HideoutTimerEntry[];
  marketMode: MarketGameMode;
  onClose: () => void;
  onAddTimer: (entry: {
    kind: HideoutTimerEntry["kind"];
    label: string;
    durationSec: number;
    stationNameKo?: string | null;
    iconLink?: string | null;
  }) => void;
  onRemoveTimer: (id: string) => void;
  onClearFinished: () => void;
}

const QUICK_PRESETS: {
  kind: HideoutTimerEntry["kind"];
  label: string;
  stationNameKo: string;
  durationSec: number;
}[] = [
  { kind: "cultist", label: "컬티스트 서클 (6시간 · 퀘스트 보상)", stationNameKo: "컬티스트 서클", durationSec: 6 * 3600 },
  { kind: "cultist", label: "컬티스트 서클 (14시간 · 고가치)", stationNameKo: "컬티스트 서클", durationSec: 14 * 3600 },
  { kind: "scav_case", label: "스캐브 케이스 · 문샤인", stationNameKo: "스캐브 케이스", durationSec: 4 * 3600 + 30 * 60 },
  { kind: "scav_case", label: "스캐브 케이스 · 정보 폴더", stationNameKo: "스캐브 케이스", durationSec: 5 * 3600 + 30 * 60 },
  { kind: "scav_case", label: "스캐브 케이스 · 95,000₽", stationNameKo: "스캐브 케이스", durationSec: 2 * 3600 + 30 * 60 },
  { kind: "scav_case", label: "스캐브 케이스 · 15,000₽", stationNameKo: "스캐브 케이스", durationSec: 1 * 3600 + 50 * 60 },
  { kind: "scav_case", label: "스캐브 케이스 · 2,500₽", stationNameKo: "스캐브 케이스", durationSec: 1 * 3600 },
];

export function formatTimerCountdown(msRemaining: number): string {
  if (msRemaining <= 0) return "완료됨";
  const totalSec = Math.ceil(msRemaining / 1000);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function HideoutTimersModal({
  isOpen,
  timers,
  marketMode,
  onClose,
  onAddTimer,
  onRemoveTimer,
  onClearFinished,
}: HideoutTimersModalProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [customLabel, setCustomLabel] = useState("");
  const [customHours, setCustomHours] = useState("1");
  const [customMinutes, setCustomMinutes] = useState("0");

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const sorted = [...timers].sort((a, b) => a.endsAtMs - b.endsAtMs);
  const finishedCount = sorted.filter((t) => t.endsAtMs <= nowMs).length;

  const handleAddCustom = () => {
    const h = Math.max(0, Number(customHours) || 0);
    const m = Math.max(0, Number(customMinutes) || 0);
    const durationSec = Math.round(h * 3600 + m * 60);
    if (durationSec <= 0) return;
    onAddTimer({
      kind: "custom",
      label: customLabel.trim() || "하이드아웃 타이머",
      stationNameKo: "수동 타이머",
      durationSec,
    });
    setCustomLabel("");
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="하이드아웃 타이머"
    >
      <div className="modal-panel timers-modal" onClick={(e) => e.stopPropagation()}>
        <div className="settings-header">
          <div className="settings-title-group">
            <Timer size={18} color="var(--accent-bright)" />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>하이드아웃 타이머</h2>
                <span className={`nav-sub-pill mode-${marketMode}`}>
                  {marketMode === "pve" ? "PVE" : "PVP"}
                </span>
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-1)" }}>
                제작 · 컬티스트 서클 · 스캐브 케이스 완료 시 인앱 알림과 사운드로 알려드립니다
              </div>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn-sm"
            onClick={onClose}
            aria-label="타이머 닫기"
          >
            <X size={16} />
          </button>
        </div>

        <div className="settings-body">
          <div className="settings-stack">
            {/* Active timers */}
            <div className="settings-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                <div className="settings-section-label">
                  진행 중 / 완료 타이머 ({sorted.length})
                </div>
                {finishedCount > 0 && (
                  <button type="button" className="text-btn" onClick={onClearFinished}>
                    <Trash2 size={12} />
                    <span>완료 항목 정리 ({finishedCount})</span>
                  </button>
                )}
              </div>

              {sorted.length === 0 ? (
                <div className="timer-empty-hint">
                  <Clock size={16} color="var(--text-2)" />
                  <span>실행 중인 타이머가 없습니다. 아래 프리셋이나 제작·바터 탭에서 시작하세요.</span>
                </div>
              ) : (
                <div className="timer-list">
                  {sorted.map((t) => {
                    const rem = t.endsAtMs - nowMs;
                    const done = rem <= 0;
                    const total = Math.max(1, t.endsAtMs - t.startedAtMs);
                    const pct = Math.min(100, Math.max(0, Math.round(((nowMs - t.startedAtMs) / total) * 100)));
                    return (
                      <div key={t.id} className={`timer-row ${done ? "is-done" : ""}`}>
                        <div className="timer-row-main">
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            {done ? (
                              <CheckCircle2 size={14} color="var(--pmc)" />
                            ) : (
                              <Flame size={14} color="var(--accent-bright)" />
                            )}
                            <strong style={{ fontSize: 13 }}>{t.label}</strong>
                            {t.stationNameKo && (
                              <span className="nav-sub-pill">{t.stationNameKo}</span>
                            )}
                            <span className={`nav-sub-pill mode-${t.gameMode === "pve" ? "pve" : "regular"}`}>
                              {t.gameMode === "pve" ? "PVE" : "PVP"}
                            </span>
                          </div>
                          <div className="timer-progress-track">
                            <div
                              className={`timer-progress-fill ${done ? "is-done" : ""}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <div className="timer-row-right">
                          <span className={`timer-countdown ${done ? "is-done" : ""}`}>
                            {formatTimerCountdown(rem)}
                          </span>
                          <button
                            type="button"
                            className="icon-btn-sm"
                            title="다시 시작"
                            onClick={() => {
                              const origDurSec = Math.max(60, Math.round((t.endsAtMs - t.startedAtMs) / 1000));
                              onRemoveTimer(t.id);
                              onAddTimer({
                                kind: t.kind,
                                label: t.label,
                                durationSec: origDurSec,
                                stationNameKo: t.stationNameKo,
                                iconLink: t.iconLink,
                              });
                            }}
                          >
                            <RotateCcw size={13} />
                          </button>
                          <button
                            type="button"
                            className="icon-btn-sm"
                            title="타이머 삭제"
                            onClick={() => onRemoveTimer(t.id)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Quick Presets */}
            <div className="settings-card">
              <div className="settings-section-label">빠른 프리셋 원클릭 시작</div>
              <div className="timer-preset-grid">
                {QUICK_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    className="timer-preset-btn"
                    onClick={() =>
                      onAddTimer({
                        kind: p.kind,
                        label: p.label,
                        stationNameKo: p.stationNameKo,
                        durationSec: p.durationSec,
                      })
                    }
                  >
                    <Plus size={13} />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Custom Timer */}
            <div className="settings-card">
              <div className="settings-section-label">직접 타이머 추가</div>
              <div className="path-input-row" style={{ flexWrap: "wrap" }}>
                <input
                  type="text"
                  className="text-input"
                  style={{ flex: "1 1 200px" }}
                  placeholder="타이머 이름 (예: 비트코인 수령)"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                />
                <label className="timer-num-field">
                  <input
                    type="number"
                    min={0}
                    max={99}
                    className="text-input"
                    style={{ width: 64 }}
                    value={customHours}
                    onChange={(e) => setCustomHours(e.target.value)}
                  />
                  <span>시간</span>
                </label>
                <label className="timer-num-field">
                  <input
                    type="number"
                    min={0}
                    max={59}
                    className="text-input"
                    style={{ width: 64 }}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                  />
                  <span>분</span>
                </label>
                <button type="button" className="hud-pill-btn accent" onClick={handleAddCustom}>
                  <Plus size={13} />
                  <span>시작</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
