import { useEffect, useState } from "react";
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  Compass,
  FolderOpen,
  Layers,
  LocateFixed,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import type {
  LocationTrackerSettings,
  MapConfigEntry,
  MapInteriorSpec,
  OverlaySettings,
  PlayerLocation,
  WatcherStatus,
} from "../types/tarkov";
import {
  computeMapHeadingDeg,
  getCompassLabel,
  resolveWorldFloor,
} from "../lib/coords";
import { isTauriRuntime } from "../lib/persistence";
import {
  parseTarkovScreenshotFilename,
  SAMPLE_TARKOV_SCREENSHOTS,
} from "../lib/screenshotParser";

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: "location" | "overlays";
  locationTracker: LocationTrackerSettings;
  overlays: OverlaySettings;
  watcherStatus: WatcherStatus | null;
  watcherError: string | null;
  browserDirName: string | null;
  supportsBrowserDirPicker: boolean;
  playerLocation: PlayerLocation | null;
  activeMapConfig: MapConfigEntry | null;
  activeMapInterior: MapInteriorSpec | undefined;
  onClose: () => void;
  onUpdateLocationTracker: (next: LocationTrackerSettings) => void;
  onUpdateOverlays: (next: OverlaySettings) => void;
  onScanLatest: (overridePath?: string) => void;
  onFillDefaultPath: () => Promise<string | null>;
  onConnectBrowserDir: () => void;
  onDisconnectBrowserDir: () => void;
  onApplyParsedLocation: (loc: PlayerLocation) => void;
  onClearPlayerLocation: () => void;
}

function getFloorLabelKo(
  floorName: string,
  mapKey?: string,
  interior?: MapInteriorSpec,
): string {
  if (mapKey === "interchange") {
    if (floorName === "Ground Level") return "지하주차장";
    if (floorName === "2nd Floor") return "몰 1층";
    if (floorName === "3rd Floor") return "몰 2층";
  }
  const found = interior?.floorLayers.find((f) => f.nameEn === floorName);
  return found?.nameKo ?? (floorName === "Ground Level" ? "지상 / 1층" : floorName);
}

export function SettingsModal({
  isOpen,
  initialTab = "location",
  locationTracker,
  overlays,
  watcherStatus,
  watcherError,
  browserDirName,
  supportsBrowserDirPicker,
  playerLocation,
  activeMapConfig,
  activeMapInterior,
  onClose,
  onUpdateLocationTracker,
  onUpdateOverlays,
  onScanLatest,
  onFillDefaultPath,
  onConnectBrowserDir,
  onDisconnectBrowserDir,
  onApplyParsedLocation,
  onClearPlayerLocation,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"location" | "overlays">(initialTab);
  const [pathDraft, setPathDraft] = useState(locationTracker.screenshotDir);
  const [manualFilename, setManualFilename] = useState("");
  const [manualFeedback, setManualFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);

  const isTauri = isTauriRuntime();

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setPathDraft(locationTracker.screenshotDir);
      setManualFeedback(null);
    }
  }, [isOpen, initialTab, locationTracker.screenshotDir]);

  if (!isOpen) return null;

  const handleToggleEnabled = async (nextEnabled: boolean) => {
    let nextDir = pathDraft.trim();
    if (nextEnabled && !nextDir && isTauri) {
      const def = await onFillDefaultPath();
      if (def) {
        nextDir = def;
        setPathDraft(def);
      }
    }
    onUpdateLocationTracker({
      ...locationTracker,
      enabled: nextEnabled,
      screenshotDir: nextDir,
    });
  };

  const handleApplyPath = () => {
    onUpdateLocationTracker({
      ...locationTracker,
      screenshotDir: pathDraft.trim(),
    });
  };

  const handleUseDefaultPath = async () => {
    if (isTauri) {
      const def = await onFillDefaultPath();
      if (def) {
        setPathDraft(def);
        onUpdateLocationTracker({
          ...locationTracker,
          screenshotDir: def,
        });
      }
    } else {
      const winSample = String.raw`C:\Users\사용자\Documents\Escape from Tarkov\Screenshots`;
      setPathDraft(winSample);
      onUpdateLocationTracker({
        ...locationTracker,
        screenshotDir: winSample,
      });
    }
  };

  const handleApplyManualFilename = (rawName: string, labelPrefix?: string) => {
    const parsed = parseTarkovScreenshotFilename(rawName, Date.now());
    if (!parsed) {
      setManualFeedback({
        kind: "err",
        text: "타르코프 스크린샷 파일명에서 좌표(X, Y, Z)를 인식하지 못했습니다. 예: 2026-12-15[14-30]_180.60, 6.80, 149.30_0.00000, 0.38268, 0.00000, 0.92388_14.30 (0).png",
      });
      return;
    }
    onApplyParsedLocation(parsed);
    setManualFeedback({
      kind: "ok",
      text: `${labelPrefix ? `${labelPrefix} · ` : ""}지도에 반영됨 (X ${parsed.x.toFixed(1)}, Y ${parsed.y.toFixed(1)}, Z ${parsed.z.toFixed(1)})`,
    });
  };

  const resolvedFloor =
    playerLocation && activeMapConfig?.calibration
      ? resolveWorldFloor(
          playerLocation.x,
          playerLocation.y,
          playerLocation.z,
          activeMapConfig.calibration,
          "Ground Level",
        )
      : null;

  const headingDeg =
    playerLocation?.worldYawDeg != null
      ? activeMapConfig?.calibration
        ? computeMapHeadingDeg(playerLocation.worldYawDeg, activeMapConfig.calibration)
        : playerLocation.worldYawDeg
      : null;

  const isWatchingLive =
    locationTracker.enabled &&
    (isTauri ? Boolean(watcherStatus?.watching) : Boolean(browserDirName));

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="설정"
    >
      <div
        className="modal-panel settings-modal"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="settings-header">
          <div className="settings-title-group">
            <LocateFixed size={18} color="var(--pmc)" />
            <div>
              <h2 style={{ margin: 0, fontSize: 16 }}>설정</h2>
              <div style={{ fontSize: 11.5, color: "var(--text-1)" }}>
                인게임 스크린샷 기반 내 위치 추적 &amp; 지도 표시 옵션
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={onClose}
            aria-label="설정 닫기"
          >
            <X size={16} />
          </button>
        </div>

        <div className="settings-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "location"}
            className={`settings-tab-btn ${activeTab === "location" ? "active" : ""}`}
            onClick={() => setActiveTab("location")}
          >
            <Compass size={14} />
            <span>내 위치 찾기</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "overlays"}
            className={`settings-tab-btn ${activeTab === "overlays" ? "active" : ""}`}
            onClick={() => setActiveTab("overlays")}
          >
            <SlidersHorizontal size={14} />
            <span>지도 표시 설정</span>
          </button>
        </div>

        <div className="settings-body">
          {activeTab === "location" ? (
            <div className="settings-stack">
              <div className="settings-info-callout">
                <Camera size={16} style={{ flexShrink: 0, marginTop: 2, color: "var(--pmc)" }} />
                <div>
                  <strong style={{ color: "var(--text-0)" }}>
                    PrintScreen 스크린샷 파일명 자동 파싱 (안티치트 안전)
                  </strong>
                  <div style={{ marginTop: 3 }}>
                    타르코프 게임 내에서 스크린샷을 찍으면 파일명에{" "}
                    <code>X, Y(높이), Z</code> 좌표와 카메라 회전값(쿼터니언)이 기록됩니다.
                    게임 메모리에 접근하지 않고 저장된 파일명만 읽어{" "}
                    <strong style={{ color: "var(--text-0)" }}>현재 위치 · 바라보는 시선 방향 · 층수</strong>
                    를 지도에 표시합니다. (파일명에 맵 이름은 없으므로 인게임과 동일한 맵을 열어주세요.)
                  </div>
                </div>
              </div>

              {/* Master Toggle */}
              <div className="settings-card">
                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title">내 위치 찾기</div>
                    <div className="settings-row-sub">
                      스크린샷 폴더에 새 이미지가 생성되면 내 위치와 시선 방향을 지도에 표시합니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    aria-label="내 위치 찾기 활성화"
                    checked={locationTracker.enabled}
                    onChange={(e) => void handleToggleEnabled(e.target.checked)}
                  />
                </label>
              </div>

              {/* Folder Path Configuration */}
              <div className="settings-card">
                <div className="settings-section-label">스크린샷 저장 경로</div>
                <div className="path-input-row">
                  <input
                    type="text"
                    className="text-input"
                    aria-label="스크린샷 저장 경로"
                    placeholder="예: C:\Users\사용자\Documents\Escape from Tarkov\Screenshots"
                    value={pathDraft}
                    onChange={(e) => setPathDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApplyPath();
                    }}
                  />
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={() => void handleUseDefaultPath()}
                    title="기본 문서/Escape from Tarkov/Screenshots 경로 채우기"
                  >
                    <FolderOpen size={13} />
                    <span>기본 경로</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill-btn accent"
                    onClick={handleApplyPath}
                  >
                    <span>경로 적용</span>
                  </button>
                </div>

                {/* Watcher Status Line */}
                <div className={`tracker-status-banner ${isWatchingLive ? "watching" : watcherError ? "error" : "idle"}`}>
                  <div className="tracker-status-left">
                    {isWatchingLive ? (
                      <CheckCircle2 size={14} color="var(--pmc)" />
                    ) : watcherError ? (
                      <AlertCircle size={14} color="var(--danger)" />
                    ) : (
                      <LocateFixed size={14} color="var(--text-1)" />
                    )}
                    <span>
                      {isTauri ? (
                        isWatchingLive ? (
                          <>
                            실시간 감시 중 ·{" "}
                            <strong>{watcherStatus?.resolvedPath || locationTracker.screenshotDir}</strong>{" "}
                            (좌표 스샷 {watcherStatus?.screenshotCount ?? 0}개)
                          </>
                        ) : watcherError ? (
                          watcherError
                        ) : locationTracker.enabled ? (
                          "경로를 입력하고 '경로 적용'을 누르면 감시를 시작합니다."
                        ) : (
                          "비활성 상태 — '내 위치 찾기'를 켜면 폴더 감시를 시작합니다."
                        )
                      ) : browserDirName ? (
                        <>
                          브라우저 폴더 감시 중 · <strong>{browserDirName}</strong> (400ms 간격)
                        </>
                      ) : watcherError ? (
                        watcherError
                      ) : (
                        "웹 프리뷰에서는 경로 저장 외에 아래 '브라우저 폴더 연결' 또는 파일/테스트 입력으로 바로 확인할 수 있습니다."
                      )}
                    </span>
                  </div>

                  <div style={{ display: "flex", gap: 6, flexShrink: 0, flexWrap: "wrap" }}>
                    {isTauri && (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => onScanLatest(pathDraft.trim())}
                      >
                        <RefreshCw size={12} />
                        <span>최신 스샷 불러오기</span>
                      </button>
                    )}

                    {!isTauri && supportsBrowserDirPicker && (
                      browserDirName ? (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={onDisconnectBrowserDir}
                        >
                          폴더 연결 해제
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="text-btn"
                          style={{ borderColor: "var(--pmc)", color: "var(--pmc)" }}
                          onClick={onConnectBrowserDir}
                        >
                          <FolderOpen size={12} />
                          <span>브라우저 폴더 연결</span>
                        </button>
                      )
                    )}
                  </div>
                </div>
              </div>

              {/* Tracking Behavior Checkboxes */}
              <div className="settings-card">
                <div className="settings-section-label">추적 동작 옵션</div>
                <div className="settings-checks-grid">
                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <Layers size={14} color="var(--pmc)" />
                      층수 자동 전환 (Y 높이 + 건물 범위 기반)
                    </span>
                    <input
                      type="checkbox"
                      checked={locationTracker.autoSwitchFloor}
                      onChange={(e) =>
                        onUpdateLocationTracker({
                          ...locationTracker,
                          autoSwitchFloor: e.target.checked,
                        })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <LocateFixed size={14} color="var(--pmc)" />
                      새 스크린샷 시 내 위치로 지도 자동 이동
                    </span>
                    <input
                      type="checkbox"
                      checked={locationTracker.autoCenter}
                      onChange={(e) =>
                        onUpdateLocationTracker({
                          ...locationTracker,
                          autoCenter: e.target.checked,
                        })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <Compass size={14} color="var(--shared)" />
                      최근 이동 경로(점선) 표시
                    </span>
                    <input
                      type="checkbox"
                      checked={locationTracker.showTrail}
                      onChange={(e) =>
                        onUpdateLocationTracker({
                          ...locationTracker,
                          showTrail: e.target.checked,
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              {/* Current Detected Position Readout */}
              {playerLocation && (
                <div className="settings-card detected-pos-card">
                  <div className="detected-pos-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                      <LocateFixed size={15} color="var(--pmc)" />
                      <strong>현재 인식된 내 위치</strong>
                    </div>
                    <button
                      type="button"
                      className="text-btn"
                      onClick={onClearPlayerLocation}
                    >
                      <Trash2 size={12} />
                      <span>내 위치 지우기</span>
                    </button>
                  </div>
                  <div className="detected-pos-grid">
                    <div>
                      <span className="meta-k">월드 좌표</span>
                      <code>
                        X {playerLocation.x.toFixed(2)}, Y {playerLocation.y.toFixed(2)}, Z{" "}
                        {playerLocation.z.toFixed(2)}
                      </code>
                    </div>
                    <div>
                      <span className="meta-k">바라보는 방향</span>
                      <span>
                        {headingDeg != null
                          ? `${getCompassLabel(headingDeg)} · ${Math.round(headingDeg)}°`
                          : "회전 정보 없음"}
                      </span>
                    </div>
                    <div>
                      <span className="meta-k">판별된 층수</span>
                      <span>
                        {resolvedFloor && activeMapConfig
                          ? `${activeMapConfig.nameKo} · ${getFloorLabelKo(
                              resolvedFloor,
                              activeMapConfig.canonicalMapKey,
                              activeMapInterior,
                            )}`
                          : "맵을 열면 자동 판별"}
                      </span>
                    </div>
                  </div>
                  <div className="detected-filename">
                    파일명: <code>{playerLocation.filename}</code>
                  </div>
                </div>
              )}

              {/* Manual Test / Verification Input */}
              <div className="settings-card">
                <div className="settings-section-label">스크린샷 파일 테스트 / 수동 입력</div>
                <div className="path-input-row">
                  <input
                    type="text"
                    className="text-input"
                    aria-label="스크린샷 파일명 테스트 입력"
                    placeholder="파일명 붙여넣기 (예: 2026-12-15[14-30]_180.60, 6.80, 149.30_0.00, 0.38, 0.00, 0.92 (0).png)"
                    value={manualFilename}
                    onChange={(e) => setManualFilename(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApplyManualFilename(manualFilename);
                    }}
                  />
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={() => handleApplyManualFilename(manualFilename)}
                  >
                    적용
                  </button>
                  <label className="hud-pill-btn" style={{ cursor: "pointer" }}>
                    <Upload size={13} />
                    <span>파일 선택</span>
                    <input
                      type="file"
                      accept="image/*"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) {
                          setManualFilename(file.name);
                          handleApplyManualFilename(file.name, "파일");
                        }
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>

                <div className="sample-test-row">
                  <span style={{ fontSize: 11, color: "var(--text-2)", fontWeight: 700 }}>
                    빠른 샘플:
                  </span>
                  {SAMPLE_TARKOV_SCREENSHOTS.map((sample) => (
                    <button
                      key={sample.id}
                      type="button"
                      className="sample-pill-btn"
                      title={`${sample.detailKo}\n${sample.filename}`}
                      onClick={() => {
                        setManualFilename(sample.filename);
                        handleApplyManualFilename(sample.filename, sample.labelKo);
                      }}
                    >
                      {sample.labelKo}
                    </button>
                  ))}
                </div>

                {manualFeedback && (
                  <div
                    className={`manual-feedback ${manualFeedback.kind}`}
                  >
                    {manualFeedback.text}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="settings-stack">
              <div className="settings-card">
                <div className="settings-section-label">핀 &amp; 라벨 표시</div>
                <div className="settings-checks-grid">
                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#94a3b8" }} />
                      핀 텍스트 라벨 항상 표시 (끄면 클릭 시 라벨 고정)
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.pinLabels}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, pinLabels: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-section-label">지도 정보 레이어</div>
                <div className="settings-checks-grid">
                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--accent)" }} />
                      활성 퀘스트 위치
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.quests}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, quests: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--pmc)" }} />
                      PMC 탈출구 (공용 포함)
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.pmcExtracts}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, pmcExtracts: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#e2e8f0" }} />
                      지도 내 구역 · 매장 라벨
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.labels}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, labels: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--scav)" }} />
                      Scav 탈출구
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.scavExtracts}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, scavExtracts: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--transit)" }} />
                      맵 이동 (Transit)
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.transits}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, transits: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--accent-bright)" }} />
                      전체 열쇠 잠금 문
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.locks}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, locks: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "var(--danger)" }} />
                      지뢰 · 저격 위험구역
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.hazards}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, hazards: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
