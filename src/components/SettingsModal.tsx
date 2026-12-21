import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Bell,
  Camera,
  Check,
  CheckCircle2,
  Compass,
  Download,
  ExternalLink,
  FolderOpen,
  History,
  Layers,
  LocateFixed,
  Map as MapIcon,
  RefreshCw,
  ScrollText,
  SlidersHorizontal,
  Timer,
  Trash2,
  Upload,
  Volume2,
  X,
} from "lucide-react";
import type { AppUpdateState } from "../lib/updater";
import { formatBytesCompact, GITHUB_RELEASES_URL } from "../lib/updater";
import { playAlertSound } from "../lib/audioAlerts";
import type {
  EftLogInsightsResult,
  LocationTrackerSettings,
  MapConfigEntry,
  MapInteriorSpec,
  OverlaySettings,
  PlayerLocation,
  QuestLogEvent,
  QuestLogModeFilter,
  QuestLogScanResult,
  QuestLogSyncSettings,
  QuestLogWatcherStatus,
  TarkovTask,
  WatcherStatus,
} from "../types/tarkov";
import {
  computeMapHeadingDeg,
  getCompassLabel,
  resolveWorldFloor,
} from "../lib/coords";
import { summarizeMailInbox } from "../lib/eftLogInsights";
import { isTauriRuntime } from "../lib/persistence";
import { summarizeScanAgainstDataset } from "../lib/questLogParser";
import {
  parseTarkovScreenshotFilename,
  SAMPLE_TARKOV_SCREENSHOTS,
} from "../lib/screenshotParser";

interface SettingsModalProps {
  isOpen: boolean;
  initialTab?: "location" | "questLogs" | "overlays" | "updates";
  locationTracker: LocationTrackerSettings;
  overlays: OverlaySettings;
  questLogSync: QuestLogSyncSettings;
  watcherStatus: WatcherStatus | null;
  watcherError: string | null;
  questLogWatcherStatus: QuestLogWatcherStatus | null;
  questLogWatcherError: string | null;
  recentQuestLogEvents: QuestLogEvent[];
  lastQuestScanSummary: QuestLogScanResult | null;
  logInsights: EftLogInsightsResult | null;
  dismissedMailIds: Set<string>;
  tasksById: Record<string, TarkovTask>;
  browserDirName: string | null;
  supportsBrowserDirPicker: boolean;
  playerLocation: PlayerLocation | null;
  activeMapConfig: MapConfigEntry | null;
  activeMapInterior: MapInteriorSpec | undefined;
  updateState: AppUpdateState;
  onClose: () => void;
  onUpdateLocationTracker: (next: LocationTrackerSettings) => void;
  onUpdateOverlays: (next: OverlaySettings) => void;
  onUpdateQuestLogSync: (next: QuestLogSyncSettings) => void;
  onScanLatest: (overridePath?: string) => void;
  onFillDefaultPath: () => Promise<string | null>;
  onFillDefaultQuestLogsDir: () => Promise<string | null>;
  onScanQuestLogs: (overridePath?: string) => Promise<QuestLogScanResult | null>;
  onParseUploadedQuestLogs: (files: File[]) => Promise<QuestLogScanResult | null>;
  onApplyQuestLogScan: (
    scan: QuestLogScanResult,
    mode: "merge" | "replace",
  ) => {
    addedActive: number;
    addedCompleted: number;
    totalCompleted: number;
    totalActive: number;
  };
  onOpenQuestDetail: (taskId: string) => void;
  onOpenHistory: () => void;
  onOpenExpiryInbox: () => void;
  onConnectBrowserDir: () => void;
  onDisconnectBrowserDir: () => void;
  onApplyParsedLocation: (loc: PlayerLocation) => void;
  onClearPlayerLocation: () => void;
  onCheckForUpdates: () => void;
  onInstallUpdate: () => void;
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
  questLogSync,
  watcherStatus,
  watcherError,
  questLogWatcherStatus,
  questLogWatcherError,
  recentQuestLogEvents,
  lastQuestScanSummary,
  logInsights,
  dismissedMailIds,
  tasksById,
  browserDirName,
  supportsBrowserDirPicker,
  playerLocation,
  activeMapConfig,
  activeMapInterior,
  updateState,
  onClose,
  onUpdateLocationTracker,
  onUpdateOverlays,
  onUpdateQuestLogSync,
  onScanLatest,
  onFillDefaultPath,
  onFillDefaultQuestLogsDir,
  onScanQuestLogs,
  onParseUploadedQuestLogs,
  onApplyQuestLogScan,
  onOpenQuestDetail,
  onOpenHistory,
  onOpenExpiryInbox,
  onConnectBrowserDir,
  onDisconnectBrowserDir,
  onApplyParsedLocation,
  onClearPlayerLocation,
  onCheckForUpdates,
  onInstallUpdate,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<"location" | "questLogs" | "overlays" | "updates">(
    initialTab,
  );
  const [pathDraft, setPathDraft] = useState(locationTracker.screenshotDir);
  const [logsPathDraft, setLogsPathDraft] = useState(questLogSync.logsDir);
  const [questLogBusy, setQuestLogBusy] = useState(false);
  const [questLogFeedback, setQuestLogFeedback] = useState<{
    kind: "ok" | "err";
    text: string;
  } | null>(null);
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
      setLogsPathDraft(questLogSync.logsDir);
      setManualFeedback(null);
      setQuestLogFeedback(null);
    }
  }, [isOpen, initialTab, locationTracker.screenshotDir, questLogSync.logsDir]);

  const scanDatasetSummary = useMemo(
    () =>
      lastQuestScanSummary
        ? summarizeScanAgainstDataset(lastQuestScanSummary, tasksById)
        : null,
    [lastQuestScanSummary, tasksById],
  );

  const mailSummary = useMemo(
    () =>
      logInsights
        ? summarizeMailInbox(logInsights.mails, dismissedMailIds, Date.now())
        : null,
    [logInsights, dismissedMailIds],
  );

  if (!isOpen) return null;

  const anyLogFeatureEnabled =
    questLogSync.enabled ||
    questLogSync.autoSwitchMap ||
    questLogSync.expiryAlertsEnabled;

  const handleToggleQuestLogOption = async (
    field:
      | "enabled"
      | "autoSwitchMap"
      | "expiryAlertsEnabled"
      | "autoSwitchProfileByLog"
      | "raidTimerEnabled"
      | "liveTradeAlertsEnabled"
      | "audioAlertsEnabled",
    nextValue: boolean,
  ) => {
    let nextDir = logsPathDraft.trim();
    if (
      nextValue &&
      !nextDir &&
      isTauri &&
      (field === "enabled" ||
        field === "autoSwitchMap" ||
        field === "expiryAlertsEnabled" ||
        field === "autoSwitchProfileByLog" ||
        field === "raidTimerEnabled" ||
        field === "liveTradeAlertsEnabled")
    ) {
      const def = await onFillDefaultQuestLogsDir();
      if (def) {
        nextDir = def;
        setLogsPathDraft(def);
      }
    }
    onUpdateQuestLogSync({
      ...questLogSync,
      [field]: nextValue,
      logsDir: nextDir,
    });
  };

  const handleApplyLogsPath = () => {
    onUpdateQuestLogSync({
      ...questLogSync,
      logsDir: logsPathDraft.trim(),
    });
  };

  const handleUseDefaultLogsPath = async () => {
    if (isTauri) {
      const def = await onFillDefaultQuestLogsDir();
      if (def) {
        setLogsPathDraft(def);
        onUpdateQuestLogSync({
          ...questLogSync,
          logsDir: def,
        });
      }
    } else {
      const winSample = String.raw`C:\Battlestate Games\Escape from Tarkov\Logs`;
      setLogsPathDraft(winSample);
      onUpdateQuestLogSync({
        ...questLogSync,
        logsDir: winSample,
      });
    }
  };

  const handleRunScanLogs = async () => {
    const target = logsPathDraft.trim();
    if (!target) {
      setQuestLogFeedback({
        kind: "err",
        text: "먼저 EFT Logs 폴더 경로를 입력해 주세요.",
      });
      return;
    }
    setQuestLogBusy(true);
    setQuestLogFeedback(null);
    onUpdateQuestLogSync({ ...questLogSync, logsDir: target });
    const res = await onScanQuestLogs(target);
    setQuestLogBusy(false);
    if (!res) {
      setQuestLogFeedback({
        kind: "err",
        text: "로그 폴더를 스캔하지 못했습니다. 위 경로와 오류 메시지를 확인하세요.",
      });
    }
  };

  const handleUploadLogFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    setQuestLogBusy(true);
    setQuestLogFeedback(null);
    const res = await onParseUploadedQuestLogs(files);
    setQuestLogBusy(false);
    if (!res) {
      setQuestLogFeedback({
        kind: "err",
        text: "선택한 파일에서 push-notifications 로그를 읽지 못했습니다.",
      });
    } else if (res.filesScanned === 0) {
      setQuestLogFeedback({
        kind: "err",
        text: "선택한 항목 중 조건(모드 필터)에 맞는 *push-notifications_*.log 파일이 없습니다.",
      });
    }
  };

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
                스크린샷 위치 추적 · EFT 로그 연동 · 지도 표시 옵션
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
            aria-selected={activeTab === "questLogs"}
            className={`settings-tab-btn ${activeTab === "questLogs" ? "active" : ""}`}
            onClick={() => setActiveTab("questLogs")}
          >
            <ScrollText size={14} />
            <span>로그 연동</span>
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
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "updates"}
            className={`settings-tab-btn ${activeTab === "updates" ? "active" : ""}`}
            onClick={() => setActiveTab("updates")}
          >
            <Download size={14} />
            <span>앱 업데이트</span>
            {updateState.status === "available" && (
              <span className="nav-update-dot" aria-hidden="true" />
            )}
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
          ) : activeTab === "questLogs" ? (
            <div className="settings-stack">
              <div className="settings-info-callout">
                <ScrollText size={16} style={{ flexShrink: 0, marginTop: 2, color: "var(--accent-bright)" }} />
                <div>
                  <strong style={{ color: "var(--text-0)" }}>
                    로컬 EFT 로그 읽기 전용 통합 연동 (메모리 비접근)
                  </strong>
                  <div style={{ marginTop: 3 }}>
                    타르코프 <code>Logs/log_.../</code> 폴더의{" "}
                    <code>*push-notifications_*.log</code>(퀘스트·우편 만료),{" "}
                    <code>*application_*.log</code>(레이드 맵 진입·모드),{" "}
                    <code>*backend_*.log</code>·<code>*network-connection_*.log</code>(체류 시간·핑)를
                    읽기 전용으로 분석합니다.
                  </div>
                </div>
              </div>

              {/* Log Features Toggles */}
              <div className="settings-card">
                <div className="settings-section-label">로그 기반 자동화 · 알림 기능</div>

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title">실시간 퀘스트 로그 감시</div>
                    <div className="settings-row-sub">
                      게임 중 퀘스트를 수락·완료하면 활성/완료 목록에 즉시 반영합니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    aria-label="실시간 퀘스트 로그 감시 활성화"
                    checked={questLogSync.enabled}
                    onChange={(e) => void handleToggleQuestLogOption("enabled", e.target.checked)}
                  />
                </label>

                <div className="settings-toggle-divider" />

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <MapIcon size={14} color="var(--pmc)" />
                      <span>레이드 맵 자동 전환</span>
                    </div>
                    <div className="settings-row-sub">
                      인게임에서 맵 로딩이나 트랜짓(이동)이 시작되면 앱이 자동으로 해당 지도를 엽니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    aria-label="레이드 맵 자동 전환 활성화"
                    checked={questLogSync.autoSwitchMap}
                    onChange={(e) =>
                      void handleToggleQuestLogOption("autoSwitchMap", e.target.checked)
                    }
                  />
                </label>

                <div className="settings-toggle-divider" />

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Bell size={14} color="var(--accent-bright)" />
                      <span>우편 만료 알림함 (보험 · 플리 · 보상)</span>
                    </div>
                    <div className="settings-row-sub">
                      보험 회수·플리마켓 판매금·퀘스트 보상의 수령 만료 카운트다운 버튼을 상단 바에 표시합니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    aria-label="우편 만료 알림함 활성화"
                    checked={questLogSync.expiryAlertsEnabled}
                    onChange={(e) =>
                      void handleToggleQuestLogOption("expiryAlertsEnabled", e.target.checked)
                    }
                  />
                </label>

                <div className="settings-toggle-divider" />

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title">PvP / PvE 세션 자동 프로필 전환</div>
                    <div className="settings-row-sub">
                      로그의 Session mode 변경이 감지되면 해당 모드의 퀘스트·하이드아웃 프로필로 자동 전환합니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={questLogSync.autoSwitchProfileByLog}
                    onChange={(e) =>
                      void handleToggleQuestLogOption("autoSwitchProfileByLog", e.target.checked)
                    }
                  />
                </label>

                <div className="settings-toggle-divider" />

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Timer size={14} color="var(--pmc)" />
                      <span>인앱 레이드 타이머 · 런스루 7분 카운트다운</span>
                    </div>
                    <div className="settings-row-sub">
                      매칭/로딩/출격 상태를 앱 상단 바에만 표시하고 런스루 7분 통과 시 알려줍니다 (인게임 오버레이 미사용)
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={questLogSync.raidTimerEnabled}
                    onChange={(e) =>
                      void handleToggleQuestLogOption("raidTimerEnabled", e.target.checked)
                    }
                  />
                </label>

                <div className="settings-toggle-divider" />

                <label className="settings-toggle-row">
                  <div>
                    <div className="settings-row-title">실시간 플리 판매 · BTR 배송 도착 알림</div>
                    <div className="settings-row-sub">
                      레이드 중 플리마켓 물건 판매나 BTR 택배 도착이 로그에 찍히면 인앱 토스트로 알립니다
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    className="toggle-checkbox"
                    checked={questLogSync.liveTradeAlertsEnabled}
                    onChange={(e) =>
                      void handleToggleQuestLogOption("liveTradeAlertsEnabled", e.target.checked)
                    }
                  />
                </label>

                <div className="settings-toggle-divider" />

                <div className="settings-toggle-row" style={{ gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <div className="settings-row-title" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <Volume2 size={14} color="var(--accent-bright)" />
                      <span>알림음 (Web Audio)</span>
                    </div>
                    <div className="settings-row-sub">
                      매칭 완료 · 출격 · 런스루 통과 · 판매 · 타이머 완료 시 짧은 알림음 재생
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={questLogSync.audioVolume}
                      disabled={!questLogSync.audioAlertsEnabled}
                      onChange={(e) =>
                        onUpdateQuestLogSync({
                          ...questLogSync,
                          audioVolume: Number(e.target.value),
                        })
                      }
                      aria-label="알림음 볼륨"
                      style={{ width: 96 }}
                    />
                    <button
                      type="button"
                      className="text-btn"
                      onClick={() => playAlertSound("match_found", questLogSync.audioVolume)}
                    >
                      테스트
                    </button>
                    <input
                      type="checkbox"
                      className="toggle-checkbox"
                      aria-label="오디오 알림 활성화"
                      checked={questLogSync.audioAlertsEnabled}
                      onChange={(e) =>
                        void handleToggleQuestLogOption("audioAlertsEnabled", e.target.checked)
                      }
                    />
                  </div>
                </div>
              </div>

              {/* Logs Folder Path Configuration */}
              <div className="settings-card">
                <div className="settings-section-label">EFT Logs 폴더 경로</div>
                <div className="path-input-row">
                  <input
                    type="text"
                    className="text-input"
                    aria-label="EFT Logs 폴더 경로"
                    placeholder="예: C:\Battlestate Games\Escape from Tarkov\Logs"
                    value={logsPathDraft}
                    onChange={(e) => setLogsPathDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleApplyLogsPath();
                    }}
                  />
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={() => void handleUseDefaultLogsPath()}
                    title="기본 Escape from Tarkov Logs 경로 채우기"
                  >
                    <FolderOpen size={13} />
                    <span>기본 경로</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill-btn accent"
                    onClick={handleApplyLogsPath}
                  >
                    <span>경로 적용</span>
                  </button>
                  {isTauri && (
                    <button
                      type="button"
                      className="hud-pill-btn"
                      disabled={questLogBusy}
                      onClick={() => void handleRunScanLogs()}
                    >
                      <RefreshCw size={13} />
                      <span>{questLogBusy ? "스캔 중..." : "기존 로그 일괄 스캔"}</span>
                    </button>
                  )}
                </div>

                <div
                  className={`tracker-status-banner ${
                    anyLogFeatureEnabled && isTauri && questLogWatcherStatus?.watching
                      ? "watching"
                      : questLogWatcherError
                        ? "error"
                        : "idle"
                  }`}
                >
                  <div className="tracker-status-left">
                    {anyLogFeatureEnabled && isTauri && questLogWatcherStatus?.watching ? (
                      <CheckCircle2 size={14} color="var(--pmc)" />
                    ) : questLogWatcherError ? (
                      <AlertCircle size={14} color="var(--danger)" />
                    ) : (
                      <ScrollText size={14} color="var(--text-1)" />
                    )}
                    <span>
                      {isTauri ? (
                        anyLogFeatureEnabled && questLogWatcherStatus?.watching ? (
                          <>
                            실시간 감시 중 ·{" "}
                            <strong>{questLogWatcherStatus.resolvedPath}</strong> (로그 파일{" "}
                            {questLogWatcherStatus.filesTracked}개 추적)
                          </>
                        ) : questLogWatcherError ? (
                          questLogWatcherError
                        ) : anyLogFeatureEnabled ? (
                          "Logs 폴더 경로를 입력하고 '경로 적용'을 누르면 감시를 시작합니다."
                        ) : (
                          "비활성 상태 — 위 기능 중 하나 이상을 켜거나 '기존 로그 일괄 스캔'을 실행하세요."
                        )
                      ) : questLogWatcherError ? (
                        questLogWatcherError
                      ) : (
                        "웹 프리뷰 및 macOS에서는 아래 버튼으로 복사해 온 Logs 폴더 또는 .log 파일을 직접 불러올 수 있습니다."
                      )}
                    </span>
                  </div>
                </div>
              </div>

              {/* Direct Folder / File Import (Works on macOS, Windows, and Web Preview) */}
              <div className="settings-card">
                <div className="settings-section-label">
                  직접 로그 폴더 / 파일 불러오기 (Windows · macOS · Web 공용)
                </div>
                <div className="path-input-row">
                  <label className="hud-pill-btn accent" style={{ cursor: "pointer" }}>
                    <FolderOpen size={13} />
                    <span>로그 폴더 선택</span>
                    <input
                      type="file"
                      style={{ display: "none" }}
                      aria-label="EFT 로그 폴더 선택"
                      {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                      multiple
                      onChange={(e) => {
                        void handleUploadLogFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>

                  <label className="hud-pill-btn" style={{ cursor: "pointer" }}>
                    <Upload size={13} />
                    <span>로그 파일 선택 (.log)</span>
                    <input
                      type="file"
                      accept=".log,.txt"
                      multiple
                      aria-label="EFT 로그 파일 선택"
                      style={{ display: "none" }}
                      onChange={(e) => {
                        void handleUploadLogFiles(e.target.files);
                        e.target.value = "";
                      }}
                    />
                  </label>
                </div>
                <div style={{ fontSize: 11.5, color: "var(--text-1)" }}>
                  Windows PC에서 복사한 <code>Logs</code> 폴더 전체 또는{" "}
                  <code>*push-notifications_*.log</code>(및 <code>*backend_*.log</code>)를 선택하면
                  즉시 퀘스트 수락·완료 내역을 분석합니다.
                </div>
              </div>

              {/* Scan Preview & Apply */}
              {lastQuestScanSummary && scanDatasetSummary && (
                <div className="settings-card quest-log-scan-card">
                  <div className="settings-section-label">
                    로그 분석 결과 미리보기 ({lastQuestScanSummary.resolvedPath})
                  </div>

                  <div className="quest-log-stats-row">
                    <span className="quest-log-stat-pill">
                      세션 {lastQuestScanSummary.sessionsScanned}개 · 파일{" "}
                      {lastQuestScanSummary.filesScanned}개
                    </span>
                    <span className="quest-log-stat-pill completed">
                      완료 {scanDatasetSummary.knownCompletedIds.length}개
                    </span>
                    <span className="quest-log-stat-pill active">
                      진행 중 {scanDatasetSummary.knownActiveIds.length}개
                    </span>
                    {scanDatasetSummary.knownFailedIds.length > 0 && (
                      <span className="quest-log-stat-pill failed">
                        실패 {scanDatasetSummary.knownFailedIds.length}개
                      </span>
                    )}
                    {scanDatasetSummary.ignoredUnknownCount > 0 && (
                      <span className="quest-log-stat-pill">
                        일일/이벤트 제외 {scanDatasetSummary.ignoredUnknownCount}개
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: 11.5, color: "var(--text-1)" }}>
                    감지 모드:{" "}
                    <strong>
                      {lastQuestScanSummary.detectedModes.length > 0
                        ? lastQuestScanSummary.detectedModes
                            .map((m) => (m === "pve" ? "PvE" : m === "pvp" ? "PvP" : "미분류"))
                            .join(", ")
                        : "없음"}
                    </strong>
                    {lastQuestScanSummary.latestEventAt && (
                      <> · 최신 기록: <code>{lastQuestScanSummary.latestEventAt}</code></>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={() => {
                        const res = onApplyQuestLogScan(lastQuestScanSummary, "merge");
                        setQuestLogFeedback({
                          kind: "ok",
                          text: `현재 기록에 병합 완료 — 신규 완료 +${res.addedCompleted}건, 신규 활성 +${res.addedActive}건 (총 완료 ${res.totalCompleted}건 · 활성 ${res.totalActive}건)`,
                        });
                      }}
                    >
                      <Check size={13} />
                      <span>현재 기록에 병합 (추천)</span>
                    </button>

                    <button
                      type="button"
                      className="hud-pill-btn"
                      onClick={() => {
                        const res = onApplyQuestLogScan(lastQuestScanSummary, "replace");
                        setQuestLogFeedback({
                          kind: "ok",
                          text: `로그 기준으로 덮어쓰기 완료 — 완료 ${res.totalCompleted}건, 활성 ${res.totalActive}건 반영`,
                        });
                      }}
                    >
                      <span>로그 기준으로 덮어쓰기</span>
                    </button>
                  </div>

                  {questLogFeedback && (
                    <div className={`manual-feedback ${questLogFeedback.kind}`}>
                      {questLogFeedback.text}
                    </div>
                  )}
                </div>
              )}

              {logInsights && (
                <div className="settings-card">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                    <div>
                      <div className="settings-section-label">
                        추가 로그 분석 현황 (레이드 · 만료 우편)
                      </div>
                      <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 4 }}>
                        레이드 기록 <strong>{logInsights.raids.length}회</strong> · 수령 대기 만료 우편{" "}
                        <strong>{mailSummary?.activeCount ?? 0}건</strong>
                        {mailSummary && mailSummary.urgentCount > 0 && (
                          <span style={{ color: "var(--danger)", marginLeft: 6 }}>
                            (임박 {mailSummary.urgentCount}건)
                          </span>
                        )}
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="hud-pill-btn"
                        onClick={() => {
                          onClose();
                          onOpenHistory();
                        }}
                      >
                        <History size={13} />
                        <span>History 보기</span>
                      </button>
                      {questLogSync.expiryAlertsEnabled && (
                        <button
                          type="button"
                          className="hud-pill-btn"
                          onClick={() => {
                            onClose();
                            onOpenExpiryInbox();
                          }}
                        >
                          <Bell size={13} />
                          <span>만료 알림함</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {!lastQuestScanSummary && questLogFeedback && (
                <div className={`manual-feedback ${questLogFeedback.kind}`}>
                  {questLogFeedback.text}
                </div>
              )}

              {/* Sync Options */}
              <div className="settings-card">
                <div className="settings-section-label">동기화 옵션</div>

                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, color: "var(--text-1)", fontWeight: 600 }}>
                    게임 모드 필터
                  </span>
                  <div className="filter-pill-group">
                    {(
                      [
                        ["all", "전체"],
                        ["pve", "PvE만"],
                        ["pvp", "PvP만"],
                      ] as [QuestLogModeFilter, string][]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`toggle-pill ${questLogSync.gameModeFilter === mode ? "active" : ""}`}
                        onClick={() =>
                          onUpdateQuestLogSync({ ...questLogSync, gameModeFilter: mode })
                        }
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="settings-checks-grid">
                  <label className="overlay-check">
                    <span>수락 감지 시 활성 퀘스트 자동 추가</span>
                    <input
                      type="checkbox"
                      checked={questLogSync.autoAddStarted}
                      onChange={(e) =>
                        onUpdateQuestLogSync({
                          ...questLogSync,
                          autoAddStarted: e.target.checked,
                        })
                      }
                    />
                  </label>
                  <label className="overlay-check">
                    <span>완료 감지 시 완료 기록 자동 반영 (필요 아이템 자동 차감)</span>
                    <input
                      type="checkbox"
                      checked={questLogSync.autoCompleteFinished}
                      onChange={(e) =>
                        onUpdateQuestLogSync({
                          ...questLogSync,
                          autoCompleteFinished: e.target.checked,
                        })
                      }
                    />
                  </label>
                  <label className="overlay-check">
                    <span>완료 시 선행 퀘스트 함께 완료 (과거 로그가 잘렸을 때 유용)</span>
                    <input
                      type="checkbox"
                      checked={questLogSync.autoCompletePrereqs}
                      onChange={(e) =>
                        onUpdateQuestLogSync({
                          ...questLogSync,
                          autoCompletePrereqs: e.target.checked,
                        })
                      }
                    />
                  </label>
                </div>
              </div>

              {/* Recent Detected Events */}
              {recentQuestLogEvents.length > 0 && (
                <div className="settings-card">
                  <div className="settings-section-label">
                    최근 감지된 퀘스트 이벤트 ({recentQuestLogEvents.length}건)
                  </div>
                  <div className="quest-log-events-list">
                    {recentQuestLogEvents.map((ev, idx) => {
                      const task = tasksById[ev.taskId];
                      if (!task) return null;
                      return (
                        <div
                          key={`${ev.taskId}:${ev.dt}:${idx}`}
                          className="quest-log-event-row"
                        >
                          <div className="quest-log-event-left">
                            <span className={`event-kind-badge ${ev.kind}`}>
                              {ev.kind === "completed"
                                ? "완료"
                                : ev.kind === "failed"
                                  ? "실패"
                                  : "수락"}
                            </span>
                            {ev.gameMode !== "unknown" && (
                              <span className="quest-p-tag">
                                {ev.gameMode.toUpperCase()}
                              </span>
                            )}
                            <button
                              type="button"
                              className="quest-name-link"
                              onClick={() => onOpenQuestDetail(ev.taskId)}
                            >
                              {task.nameKo}
                            </button>
                            <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                              {task.traderNameKo}
                            </span>
                          </div>
                          <span className="quest-log-event-time">
                            {ev.logTimestamp}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : activeTab === "overlays" ? (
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
                      <span className="overlay-swatch" style={{ background: "#a3e635" }} />
                      BTR 정류장 (삼림 · 타르코프 시내)
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.btrStops}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, btrStops: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#facc15" }} />
                      전력 스위치 (탈출구 · 전원 연동)
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.switches}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, switches: e.target.checked })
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

              <div className="settings-card">
                <div className="settings-section-label">스폰 위치 레이어</div>
                <div className="settings-checks-grid">
                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#38bdf8" }} />
                      PMC 스폰 위치
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.pmcSpawns}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, pmcSpawns: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#f59e0b" }} />
                      스캐브 주요 스폰
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.scavSpawns}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, scavSpawns: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#f43f5e" }} />
                      저격 스캐브 스폰
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.sniperScavSpawns}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, sniperScavSpawns: e.target.checked })
                      }
                    />
                  </label>

                  <label className="overlay-check">
                    <span className="overlay-check-left">
                      <span className="overlay-swatch" style={{ background: "#c084fc" }} />
                      보스 스폰 위치
                    </span>
                    <input
                      type="checkbox"
                      checked={overlays.bossSpawns}
                      onChange={(e) =>
                        onUpdateOverlays({ ...overlays, bossSpawns: e.target.checked })
                      }
                    />
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="settings-stack">
              <div className="settings-info-callout">
                <Download size={16} style={{ flexShrink: 0, marginTop: 2, color: "var(--pmc)" }} />
                <div>
                  <strong style={{ color: "var(--text-0)" }}>
                    GitHub Releases 자동 업데이트 (서명 검증)
                  </strong>
                  <div style={{ marginTop: 3 }}>
                    새 버전을 GitHub에 릴리즈하면 설치된 Windows·macOS 데스크톱 앱에서 바로 내려받아
                    설치·재시작할 수 있습니다. (저장된 퀘스트·진행도·하이드아웃 설정은 유지됩니다.)
                  </div>
                </div>
              </div>

              <div className="settings-card update-status-card">
                <div className="update-version-header">
                  <div>
                    <div className="settings-row-title">
                      현재 설치 버전: <code>v{updateState.currentVersion}</code>
                    </div>
                    <div className="settings-row-sub">
                      업데이트 서버: GitHub Releases (M3GU-1/Tarkov-Quest-Map)
                    </div>
                  </div>
                  <a
                    href={GITHUB_RELEASES_URL}
                    target="_blank"
                    rel="noreferrer"
                    className="text-btn"
                  >
                    <span>GitHub Releases</span>
                    <ExternalLink size={12} />
                  </a>
                </div>

                <div
                  className={`tracker-status-banner ${
                    updateState.status === "available" || updateState.status === "up-to-date"
                      ? "watching"
                      : updateState.status === "error"
                        ? "error"
                        : "idle"
                  }`}
                >
                  <div className="tracker-status-left">
                    {updateState.status === "checking" && (
                      <>
                        <RefreshCw size={14} className="spin" />
                        <span>GitHub에서 새 버전을 확인하는 중...</span>
                      </>
                    )}
                    {updateState.status === "up-to-date" && (
                      <>
                        <CheckCircle2 size={14} color="var(--pmc)" />
                        <span>
                          현재 최신 버전(<strong>v{updateState.currentVersion}</strong>)을 사용 중입니다.
                        </span>
                      </>
                    )}
                    {updateState.status === "available" && (
                      <>
                        <Download size={14} color="var(--pmc)" />
                        <span>
                          새 버전 <strong>v{updateState.availableVersion}</strong>이(가) 출시되었습니다!
                          {updateState.releaseDate ? ` (${updateState.releaseDate.slice(0, 10)})` : ""}
                        </span>
                      </>
                    )}
                    {updateState.status === "downloading" && (
                      <>
                        <RefreshCw size={14} className="spin" color="var(--accent-bright)" />
                        <span>
                          업데이트 다운로드 중...{" "}
                          {updateState.totalBytes
                            ? `${formatBytesCompact(updateState.downloadedBytes)} / ${formatBytesCompact(updateState.totalBytes)} (${updateState.progressPercent ?? 0}%)`
                            : formatBytesCompact(updateState.downloadedBytes)}
                        </span>
                      </>
                    )}
                    {updateState.status === "installing" && (
                      <>
                        <RefreshCw size={14} className="spin" color="var(--pmc)" />
                        <span>업데이트 설치 및 앱 재시작 준비 중...</span>
                      </>
                    )}
                    {updateState.status === "error" && (
                      <>
                        <AlertCircle size={14} color="var(--danger)" />
                        <span>업데이트 확인/설치 오류: {updateState.error}</span>
                      </>
                    )}
                    {updateState.status === "unsupported" && (
                      <>
                        <AlertCircle size={14} color="var(--text-1)" />
                        <span>
                          웹 프리뷰에서는 인앱 자동 설치를 지원하지 않습니다. GitHub Releases에서
                          설치 파일을 받아 실행하세요.
                        </span>
                      </>
                    )}
                    {updateState.status === "idle" && (
                      <>
                        <Download size={14} color="var(--text-1)" />
                        <span>
                          {isTauri
                            ? "'업데이트 확인'을 누르면 최신 GitHub 릴리즈를 확인합니다."
                            : "데스크톱 설치 앱(Tauri Desktop)에서 원클릭 자동 업데이트를 지원합니다."}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                {(updateState.status === "downloading" || updateState.status === "installing") && (
                  <div className="update-progress-track" aria-label="업데이트 다운로드 진행률">
                    <div
                      className="update-progress-fill"
                      style={{ width: `${updateState.progressPercent ?? 12}%` }}
                    />
                  </div>
                )}

                {updateState.releaseNotes && updateState.status === "available" && (
                  <div className="update-notes-box">
                    <div className="settings-section-label">릴리즈 노트</div>
                    <pre>{updateState.releaseNotes}</pre>
                  </div>
                )}

                <div className="update-actions-row">
                  <button
                    type="button"
                    className="hud-pill-btn"
                    disabled={
                      updateState.status === "checking" ||
                      updateState.status === "downloading" ||
                      updateState.status === "installing"
                    }
                    onClick={onCheckForUpdates}
                  >
                    <RefreshCw
                      size={13}
                      className={updateState.status === "checking" ? "spin" : undefined}
                    />
                    <span>업데이트 확인</span>
                  </button>

                  {updateState.status === "available" && (
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={onInstallUpdate}
                    >
                      <Download size={13} />
                      <span>지금 업데이트 및 재시작 (v{updateState.availableVersion})</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
