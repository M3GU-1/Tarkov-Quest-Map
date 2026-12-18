import { useMemo, useState } from "react";
import {
  Activity,
  Award,
  Clock,
  FolderOpen,
  History,
  Map as MapIcon,
  RefreshCw,
  ScrollText,
  Search,
  TrendingUp,
  Wifi,
  X,
} from "lucide-react";
import type {
  EftLogInsightsResult,
  ItemBrief,
  MapConfigEntry,
  NeededItemMeta,
} from "../types/tarkov";
import {
  buildFleaReportEntries,
  computeFleaReportStats,
  computeRaidStats,
  EUR_TPL,
  formatCurrencyAmount,
  formatDurationKo,
  RUB_TPL,
  USD_TPL,
} from "../lib/eftLogInsights";
import { isTauriRuntime } from "../lib/persistence";
import { matchesKoreanQuery } from "../lib/search";

interface HistoryViewProps {
  insights: EftLogInsightsResult | null;
  loading: boolean;
  error: string | null;
  logsDir: string;
  mapsConfig: Record<string, MapConfigEntry>;
  itemsLookupById: Record<string, ItemBrief>;
  neededItemsById: Record<string, NeededItemMeta>;
  onRefreshFromDisk: () => void;
  onUploadLogFiles: (files: File[]) => void;
  onOpenMap: (mapKey: string) => void;
  onOpenLogSettings: () => void;
}

type HistorySubTab = "raids" | "flea";
type GameModeFilter = "all" | "pve" | "pvp";
type RaidModeFilter = "all" | "Local" | "Online";
type DateRangeFilter = "all" | "7d" | "30d";
type FleaKindFilter = "all" | "sale" | "return";

export function HistoryView({
  insights,
  loading,
  error,
  logsDir,
  mapsConfig,
  itemsLookupById,
  neededItemsById,
  onRefreshFromDisk,
  onUploadLogFiles,
  onOpenMap,
  onOpenLogSettings,
}: HistoryViewProps) {
  const [subTab, setSubTab] = useState<HistorySubTab>("raids");

  // Raid history filters
  const [gameModeFilter, setGameModeFilter] = useState<GameModeFilter>("all");
  const [raidModeFilter, setRaidModeFilter] = useState<RaidModeFilter>("all");
  const [mapFilter, setMapFilter] = useState<string>("all");
  const [dateRange, setDateRange] = useState<DateRangeFilter>("all");
  const [visibleRows, setVisibleRows] = useState(50);

  // Flea report filters
  const [fleaModeFilter, setFleaModeFilter] = useState<GameModeFilter>("all");
  const [fleaKindFilter, setFleaKindFilter] = useState<FleaKindFilter>("all");
  const [fleaDateRange, setFleaDateRange] = useState<DateRangeFilter>("all");
  const [fleaQuery, setFleaQuery] = useState("");
  const [fleaVisibleRows, setFleaVisibleRows] = useState(50);

  const isTauri = isTauriRuntime();
  const allRaids = insights?.raids ?? [];
  const allFleaRatings = insights?.fleaRatings ?? [];

  const resolveItemInfo = (
    tpl: string,
  ): { nameKo: string; nameEn: string; iconLink?: string } => {
    const lk = itemsLookupById[tpl];
    if (lk) {
      return {
        nameKo: lk.nameKo || lk.nameEn || tpl,
        nameEn: lk.nameEn || "",
        iconLink: lk.iconLink,
      };
    }
    const nd = neededItemsById[tpl];
    if (nd) {
      return {
        nameKo: nd.nameKo || nd.nameEn || tpl,
        nameEn: nd.nameEn || "",
        iconLink:
          nd.iconLink || (nd.localIconPath ? `/${nd.localIconPath}` : undefined),
      };
    }
    return {
      nameKo: tpl ? `아이템 (${tpl.slice(-6)})` : "알 수 없는 아이템",
      nameEn: "",
    };
  };

  // --- Raid history computations ---
  const availableMapKeys = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of allRaids) {
      counts.set(r.mapKey, (counts.get(r.mapKey) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([k]) => k);
  }, [allRaids]);

  const filteredRaids = useMemo(() => {
    let minDayStr: string | null = null;
    if (dateRange !== "all" && allRaids.length > 0) {
      const latestMs = Date.parse(allRaids[0].startedAt.slice(0, 10) + "T00:00:00Z");
      if (Number.isFinite(latestMs)) {
        const days = dateRange === "7d" ? 7 : 30;
        const cut = new Date(latestMs - (days - 1) * 86_400_000);
        minDayStr = cut.toISOString().slice(0, 10);
      }
    }

    return allRaids.filter((r) => {
      if (gameModeFilter !== "all" && r.gameMode !== gameModeFilter) return false;
      if (raidModeFilter !== "all" && r.raidMode !== raidModeFilter) return false;
      if (mapFilter !== "all" && r.mapKey !== mapFilter) return false;
      if (minDayStr && r.startedAt.slice(0, 10) < minDayStr) return false;
      return true;
    });
  }, [allRaids, gameModeFilter, raidModeFilter, mapFilter, dateRange]);

  const stats = useMemo(() => computeRaidStats(filteredRaids), [filteredRaids]);

  const topMap = stats.mapBreakdown[0] ?? null;
  const maxMapCount = topMap?.count ?? 1;
  const maxDayTotal = useMemo(
    () => Math.max(1, ...stats.dailyTrend.map((d) => d.total)),
    [stats.dailyTrend],
  );

  // --- Flea market report computations ---
  const allFleaEntries = useMemo(
    () => buildFleaReportEntries(insights?.mails ?? []),
    [insights?.mails],
  );
  const totalFleaSaleCount = useMemo(
    () => allFleaEntries.filter((e) => e.kind === "sale").length,
    [allFleaEntries],
  );

  const filteredFleaEntries = useMemo(() => {
    let minDayStr: string | null = null;
    if (fleaDateRange !== "all" && allFleaEntries.length > 0) {
      const latestDay = allFleaEntries[0].logTimestamp.slice(0, 10);
      const latestMs = Date.parse(latestDay + "T00:00:00Z");
      if (Number.isFinite(latestMs)) {
        const days = fleaDateRange === "7d" ? 7 : 30;
        const cut = new Date(latestMs - (days - 1) * 86_400_000);
        minDayStr = cut.toISOString().slice(0, 10);
      }
    }

    return allFleaEntries.filter((e) => {
      if (fleaModeFilter !== "all" && e.gameMode !== fleaModeFilter) return false;
      if (fleaKindFilter !== "all" && e.kind !== fleaKindFilter) return false;
      if (minDayStr && e.logTimestamp.slice(0, 10) < minDayStr) return false;
      if (fleaQuery.trim()) {
        const info = resolveItemInfo(e.itemTpl);
        if (
          !matchesKoreanQuery(fleaQuery, [
            info.nameKo,
            info.nameEn,
            e.buyerNickname,
            e.itemTpl,
          ])
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    allFleaEntries,
    fleaModeFilter,
    fleaKindFilter,
    fleaDateRange,
    fleaQuery,
    itemsLookupById,
    neededItemsById,
  ]);

  const filteredRatings = useMemo(() => {
    let minDayStr: string | null = null;
    if (fleaDateRange !== "all" && allFleaEntries.length > 0) {
      const latestDay = allFleaEntries[0].logTimestamp.slice(0, 10);
      const latestMs = Date.parse(latestDay + "T00:00:00Z");
      if (Number.isFinite(latestMs)) {
        const days = fleaDateRange === "7d" ? 7 : 30;
        const cut = new Date(latestMs - (days - 1) * 86_400_000);
        minDayStr = cut.toISOString().slice(0, 10);
      }
    }

    return allFleaRatings.filter((r) => {
      if (fleaModeFilter !== "all" && r.gameMode !== fleaModeFilter) return false;
      if (minDayStr && r.logTimestamp.slice(0, 10) < minDayStr) return false;
      return true;
    });
  }, [allFleaRatings, allFleaEntries, fleaModeFilter, fleaDateRange]);

  const fleaStats = useMemo(
    () => computeFleaReportStats(filteredFleaEntries, filteredRatings),
    [filteredFleaEntries, filteredRatings],
  );

  const topFleaItem = fleaStats.topItems[0] ?? null;
  const maxTopFleaRev = Math.max(
    1,
    ...fleaStats.topItems.map((it) => it.totalRub + it.totalUsd * 150 + it.totalEur * 165),
  );
  const maxDailyRub = Math.max(
    1,
    ...fleaStats.dailySales.map((d) => d.totalRub),
  );

  const getMapLabel = (mapKey: string, fallback?: string) =>
    mapsConfig[mapKey]?.nameKo ?? fallback ?? mapKey;

  const displayedRaids = filteredRaids.slice(0, visibleRows);
  const displayedFleaRows = filteredFleaEntries.slice(0, fleaVisibleRows);

  const formatEntryPayout = (rub: number, usd: number, eur: number): string => {
    const parts: string[] = [];
    if (rub > 0) parts.push(formatCurrencyAmount(RUB_TPL, rub));
    if (usd > 0) parts.push(formatCurrencyAmount(USD_TPL, usd));
    if (eur > 0) parts.push(formatCurrencyAmount(EUR_TPL, eur));
    return parts.length > 0 ? parts.join(" + ") : "-";
  };

  return (
    <main className="selector-page history-page">
      <div className="selector-inner">
        {/* Sub-tabs */}
        <div className="progress-subtabs" role="tablist" aria-label="히스토리 보기 전환">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "raids"}
            className={`progress-subtab-btn ${subTab === "raids" ? "active" : ""}`}
            onClick={() => setSubTab("raids")}
          >
            <History size={15} />
            <span>레이드 히스토리</span>
            <span className="nav-sub-pill">{allRaids.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={subTab === "flea"}
            className={`progress-subtab-btn ${subTab === "flea" ? "active" : ""}`}
            onClick={() => setSubTab("flea")}
          >
            <TrendingUp size={15} />
            <span>플리마켓 판매 리포트</span>
            <span className="nav-sub-pill">{totalFleaSaleCount}</span>
          </button>
        </div>

        {/* Shared Header Bar */}
        <section className="history-header-card">
          <div className="history-header-left">
            <div className="history-title-row">
              {subTab === "raids" ? (
                <History size={18} color="var(--accent)" />
              ) : (
                <TrendingUp size={18} color="var(--pmc)" />
              )}
              <h1 style={{ margin: 0, fontSize: 17 }}>
                {subTab === "raids"
                  ? "레이드 히스토리 · 통계"
                  : "플리마켓 실제 판매 리포트"}
              </h1>
              {insights && (
                <span className="nav-sub-pill">
                  세션 {insights.sessionsScanned}개 ·{" "}
                  {subTab === "raids"
                    ? `총 ${allRaids.length}회 출격`
                    : `판매 ${totalFleaSaleCount}건 · 반환 ${allFleaEntries.length - totalFleaSaleCount}건`}
                </span>
              )}
            </div>
            <div className="history-subtitle">
              {subTab === "raids" ? (
                <>
                  EFT 클라이언트 로그(<code>application</code> · <code>backend</code> ·{" "}
                  <code>network-connection</code>) 기반 출격 통계 및 체류 시간 기록
                  {insights?.latestRaidAt && (
                    <>
                      {" "}
                      · 최근 기록 <code>{insights.latestRaidAt.slice(0, 16)}</code>
                    </>
                  )}
                </>
              ) : (
                <>
                  <code>push-notifications</code> 로그의 플리마켓 정산 우편(<code>type 4</code>)과
                  평판 변화(<code>RagfairNewRating</code>) 기반 누적 매출 리포트
                </>
              )}
            </div>
          </div>

          <div className="history-header-actions">
            {isTauri && logsDir.trim() && (
              <button
                type="button"
                className="hud-pill-btn accent"
                disabled={loading}
                onClick={onRefreshFromDisk}
              >
                <RefreshCw size={13} className={loading ? "spin" : undefined} />
                <span>{loading ? "로그 스캔 중..." : "로그 새로고침"}</span>
              </button>
            )}

            <label className="hud-pill-btn" style={{ cursor: "pointer" }}>
              <FolderOpen size={13} />
              <span>로그 폴더 선택</span>
              <input
                type="file"
                style={{ display: "none" }}
                aria-label="히스토리용 EFT 로그 폴더 선택"
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                multiple
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadLogFiles(Array.from(e.target.files));
                  }
                  e.target.value = "";
                }}
              />
            </label>

            <button
              type="button"
              className="hud-pill-btn"
              onClick={onOpenLogSettings}
            >
              <ScrollText size={13} />
              <span>로그 연동 설정</span>
            </button>
          </div>
        </section>

        {error && <div className="manual-feedback err">{error}</div>}

        {subTab === "raids" ? (
          <>
            {/* Raid Filter Toolbar */}
            <section className="needed-toolbar">
              <div className="needed-toolbar-bottom">
                <div className="history-filters-row">
                  <div className="filter-pill-group" role="group" aria-label="게임 모드 필터">
                    {(
                      [
                        ["all", "전체 모드"],
                        ["pve", "PVE"],
                        ["pvp", "PVP"],
                      ] as [GameModeFilter, string][]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`toggle-pill ${gameModeFilter === mode ? "active" : ""}`}
                        onClick={() => {
                          setGameModeFilter(mode);
                          setVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="filter-pill-group" role="group" aria-label="세션 유형 필터">
                    {(
                      [
                        ["all", "전체 서버"],
                        ["Local", "로컬 솔로"],
                        ["Online", "온라인/파티"],
                      ] as [RaidModeFilter, string][]
                    ).map(([rm, label]) => (
                      <button
                        key={rm}
                        type="button"
                        className={`toggle-pill ${raidModeFilter === rm ? "active" : ""}`}
                        onClick={() => {
                          setRaidModeFilter(rm);
                          setVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="filter-pill-group" role="group" aria-label="기간 필터">
                    {(
                      [
                        ["all", "전체 기간"],
                        ["7d", "최근 7일"],
                        ["30d", "최근 30일"],
                      ] as [DateRangeFilter, string][]
                    ).map(([dr, label]) => (
                      <button
                        key={dr}
                        type="button"
                        className={`toggle-pill ${dateRange === dr ? "active" : ""}`}
                        onClick={() => {
                          setDateRange(dr);
                          setVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="history-map-select-wrap">
                  <select
                    className="trader-select"
                    aria-label="맵 필터"
                    value={mapFilter}
                    onChange={(e) => {
                      setMapFilter(e.target.value);
                      setVisibleRows(50);
                    }}
                  >
                    <option value="all">모든 맵 ({allRaids.length})</option>
                    {availableMapKeys.map((mk) => (
                      <option key={mk} value={mk}>
                        {getMapLabel(mk)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </section>

            {allRaids.length === 0 ? (
              <section className="history-empty-card">
                <Activity size={28} color="var(--text-2)" />
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  아직 분석된 레이드 로그가 없습니다
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-1)", maxWidth: 520, lineHeight: 1.55 }}>
                  상단의 <strong>로그 폴더 선택</strong>으로 EFT <code>Logs</code> 폴더를 불러오거나,
                  Windows 데스크톱 앱에서는 <strong>로그 연동 설정</strong>에서 경로를 지정하면
                  맵별 출격 통계와 체류 시간을 자동으로 집계합니다.
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  {isTauri && logsDir.trim() && (
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={onRefreshFromDisk}
                    >
                      <RefreshCw size={13} />
                      <span>설정된 경로 지금 스캔</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={onOpenLogSettings}
                  >
                    <ScrollText size={13} />
                    <span>로그 연동 설정 열기</span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                <section className="kpi-strip history-kpi-strip">
                  <div className="kpi-card">
                    <div className="kpi-label">총 출격 레이드</div>
                    <div className="kpi-value">
                      {stats.totalRaids}
                      <small>회</small>
                    </div>
                    <div className="kpi-sub">
                      로컬 {stats.localCount} · 온라인 {stats.onlineCount}
                      {stats.groupCount > 0 ? ` · 파티 ${stats.groupCount}` : ""}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">레이드 체류 시간</div>
                    <div className="kpi-value">
                      {stats.totalDurationSec > 0
                        ? formatDurationKo(stats.totalDurationSec)
                        : "-"}
                    </div>
                    <div className="kpi-sub">
                      평균 {formatDurationKo(stats.avgDurationSec)}
                      {stats.avgLoadingSec != null
                        ? ` · 로딩 평균 ${stats.avgLoadingSec}초`
                        : ""}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`kpi-card ${topMap ? "clickable" : ""}`}
                    disabled={!topMap}
                    onClick={() => topMap && onOpenMap(topMap.mapKey)}
                    title={topMap ? `${getMapLabel(topMap.mapKey)} 지도 열기` : undefined}
                  >
                    <div className="kpi-label">최다 출격 맵</div>
                    <div className="kpi-value">
                      {topMap ? getMapLabel(topMap.mapKey) : "-"}
                    </div>
                    <div className="kpi-sub">
                      {topMap
                        ? `${topMap.count}회 (${topMap.sharePct}%) · 클릭하여 지도 열기`
                        : "데이터 없음"}
                    </div>
                  </button>

                  <div className="kpi-card">
                    <div className="kpi-label">네트워크 · 서버</div>
                    <div className="kpi-value">
                      {stats.avgRttMs != null ? (
                        <>
                          {stats.avgRttMs}
                          <small>ms</small>
                        </>
                      ) : (
                        "로컬 전용"
                      )}
                    </div>
                    <div className="kpi-sub">
                      {stats.topRegion
                        ? `주 서버: ${stats.topRegion.region} (${stats.topRegion.count}회)`
                        : "온라인 매치 통계 없음"}
                    </div>
                  </div>
                </section>

                <section className="history-charts-grid">
                  <div className="history-panel-card">
                    <div className="history-panel-head">
                      <div className="history-panel-title">
                        <MapIcon size={14} color="var(--accent)" />
                        <span>맵별 출격 분포</span>
                      </div>
                      <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                        클릭 시 해당 지도 열기
                      </span>
                    </div>
                    {stats.mapBreakdown.length === 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-2)", padding: "12px 0" }}>
                        필터 조건에 맞는 레이드가 없습니다.
                      </div>
                    ) : (
                      <div className="history-map-bars">
                        {stats.mapBreakdown.map((m) => (
                          <button
                            key={m.mapKey}
                            type="button"
                            className="history-map-bar-row"
                            onClick={() => onOpenMap(m.mapKey)}
                          >
                            <div className="history-map-bar-label">
                              <span>{getMapLabel(m.mapKey)}</span>
                              <small>
                                {m.avgDurationSec
                                  ? `평균 ${formatDurationKo(m.avgDurationSec)}`
                                  : ""}
                              </small>
                            </div>
                            <div className="history-bar-track">
                              <div
                                className="history-bar-fill"
                                style={{
                                  width: `${Math.max(4, (m.count / maxMapCount) * 100)}%`,
                                }}
                              />
                            </div>
                            <div className="history-map-bar-val">
                              <strong>{m.count}</strong>
                              <span>({m.sharePct}%)</span>
                            </div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="history-panel-card">
                    <div className="history-panel-head">
                      <div className="history-panel-title">
                        <Clock size={14} color="var(--pmc)" />
                        <span>일자별 출격 추이</span>
                      </div>
                      <div className="history-trend-legend">
                        <span>
                          <i style={{ background: "var(--pmc)" }} /> 로컬
                        </span>
                        <span>
                          <i style={{ background: "var(--shared)" }} /> 온라인
                        </span>
                      </div>
                    </div>
                    {stats.dailyTrend.length === 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-2)", padding: "12px 0" }}>
                        표시할 일자 데이터가 없습니다.
                      </div>
                    ) : (
                      <div className="history-trend-chart">
                        {stats.dailyTrend.map((d) => {
                          const totalH = Math.round((d.total / maxDayTotal) * 100);
                          const localPct =
                            d.total > 0 ? (d.localCount / d.total) * 100 : 0;
                          const onlinePct =
                            d.total > 0 ? (d.onlineCount / d.total) * 100 : 0;
                          return (
                            <div
                              key={d.date}
                              className="history-trend-col"
                              title={`${d.date}: 총 ${d.total}회 (로컬 ${d.localCount} · 온라인 ${d.onlineCount})`}
                            >
                              <div className="history-trend-count">{d.total}</div>
                              <div className="history-trend-bar-wrap">
                                <div
                                  className="history-trend-bar-stack"
                                  style={{ height: `${Math.max(8, totalH)}%` }}
                                >
                                  {d.onlineCount > 0 && (
                                    <div
                                      className="trend-seg online"
                                      style={{ height: `${onlinePct}%` }}
                                    />
                                  )}
                                  {d.localCount > 0 && (
                                    <div
                                      className="trend-seg local"
                                      style={{ height: `${localPct}%` }}
                                    />
                                  )}
                                </div>
                              </div>
                              <div className="history-trend-date">{d.date.slice(5)}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </section>

                <section className="history-panel-card history-table-card">
                  <div className="history-panel-head">
                    <div className="history-panel-title">
                      <Wifi size={14} color="var(--shared)" />
                      <span>출격 기록 ({filteredRaids.length}건)</span>
                    </div>
                    {filteredRaids.length > displayedRaids.length && (
                      <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                        최신 {displayedRaids.length}건 표시 중
                      </span>
                    )}
                  </div>

                  {filteredRaids.length === 0 ? (
                    <div style={{ padding: "20px 0", textAlign: "center", color: "var(--text-2)", fontSize: 12.5 }}>
                      선택한 필터에 해당하는 레이드 기록이 없습니다.
                    </div>
                  ) : (
                    <div className="history-table-scroll">
                      <table className="history-table">
                        <thead>
                          <tr>
                            <th>출격 시각</th>
                            <th>맵</th>
                            <th>모드 / 방식</th>
                            <th>체류 시간</th>
                            <th>로딩</th>
                            <th>서버 / 핑</th>
                            <th>세션 ID</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedRaids.map((r) => (
                            <tr key={r.id}>
                              <td className="mono">{r.startedAt.slice(0, 19)}</td>
                              <td>
                                <button
                                  type="button"
                                  className="history-map-link"
                                  onClick={() => onOpenMap(r.mapKey)}
                                >
                                  {getMapLabel(r.mapKey, r.rawLocation)}
                                </button>
                                {r.transitChain.length > 1 && (
                                  <span className="quest-p-tag step" style={{ marginLeft: 6 }}>
                                    트랜짓 (
                                    {r.transitChain
                                      .map((k) => getMapLabel(k))
                                      .join(" → ")}
                                    )
                                  </span>
                                )}
                              </td>
                              <td>
                                <div style={{ display: "flex", alignItems: "center", gap: 4, flexWrap: "wrap" }}>
                                  {r.gameMode !== "unknown" && (
                                    <span className={`quest-p-tag mode-${r.gameMode}`}>
                                      {r.gameMode.toUpperCase()}
                                    </span>
                                  )}
                                  <span
                                    className={`history-raid-tag ${
                                      r.raidMode === "Online" ? "online" : "local"
                                    }`}
                                  >
                                    {r.raidMode === "Online" ? "온라인" : "로컬"}
                                  </span>
                                  {r.isGroup && (
                                    <span className="history-raid-tag group">파티</span>
                                  )}
                                </div>
                              </td>
                              <td className="mono">
                                {r.durationSec != null
                                  ? formatDurationKo(r.durationSec)
                                  : "-"}
                              </td>
                              <td className="mono" style={{ color: "var(--text-1)" }}>
                                {r.loadingSec != null ? `${r.loadingSec}초` : "-"}
                              </td>
                              <td className="mono">
                                {r.serverRegion ? (
                                  <span>
                                    {r.serverRegion}
                                    {r.rttMs != null
                                      ? ` · ${Math.round(r.rttMs)}ms`
                                      : ""}
                                    {r.packetLoss != null && r.packetLoss > 0.01
                                      ? ` (${r.packetLoss.toFixed(1)}% loss)`
                                      : ""}
                                  </span>
                                ) : (
                                  <span style={{ color: "var(--text-2)" }}>
                                    로컬 호스트
                                  </span>
                                )}
                              </td>
                              <td className="mono" style={{ color: "var(--text-2)" }}>
                                {r.shortId ||
                                  r.sessionFolder.replace(/^log_/, "").slice(0, 16)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {filteredRaids.length > displayedRaids.length && (
                    <div style={{ display: "flex", justifyContent: "center", paddingTop: 10 }}>
                      <button
                        type="button"
                        className="hud-pill-btn"
                        onClick={() => setVisibleRows((v) => v + 50)}
                      >
                        더 보기 ({filteredRaids.length - displayedRaids.length}건 남음)
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        ) : (
          /* Flea Market Sales Report Tab */
          <>
            <section className="needed-toolbar">
              <div className="needed-toolbar-bottom">
                <div className="history-filters-row">
                  <div className="filter-pill-group" role="group" aria-label="플리 리포트 모드 필터">
                    {(
                      [
                        ["all", "전체 모드"],
                        ["pve", "PVE"],
                        ["pvp", "PVP"],
                      ] as [GameModeFilter, string][]
                    ).map(([mode, label]) => (
                      <button
                        key={mode}
                        type="button"
                        className={`toggle-pill ${fleaModeFilter === mode ? "active" : ""}`}
                        onClick={() => {
                          setFleaModeFilter(mode);
                          setFleaVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="filter-pill-group" role="group" aria-label="플리 거래 유형 필터">
                    {(
                      [
                        ["all", "전체 내역"],
                        ["sale", "판매 완료"],
                        ["return", "미판매 반환"],
                      ] as [FleaKindFilter, string][]
                    ).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        className={`toggle-pill ${fleaKindFilter === k ? "active" : ""}`}
                        onClick={() => {
                          setFleaKindFilter(k);
                          setFleaVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="filter-pill-group" role="group" aria-label="플리 기간 필터">
                    {(
                      [
                        ["all", "전체 기간"],
                        ["7d", "최근 7일"],
                        ["30d", "최근 30일"],
                      ] as [DateRangeFilter, string][]
                    ).map(([dr, label]) => (
                      <button
                        key={dr}
                        type="button"
                        className={`toggle-pill ${fleaDateRange === dr ? "active" : ""}`}
                        onClick={() => {
                          setFleaDateRange(dr);
                          setFleaVisibleRows(50);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="search-input-wrap flea-search-wrap">
                  <Search size={14} className="search-input-icon" />
                  <input
                    type="text"
                    className="search-input"
                    aria-label="플리 판매 아이템 또는 구매자 검색"
                    placeholder="아이템명 · 초성 · 구매자 검색..."
                    value={fleaQuery}
                    onChange={(e) => {
                      setFleaQuery(e.target.value);
                      setFleaVisibleRows(50);
                    }}
                  />
                  {fleaQuery && (
                    <button
                      type="button"
                      className="search-clear-btn"
                      aria-label="검색어 지우기"
                      onClick={() => setFleaQuery("")}
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>
            </section>

            {allFleaEntries.length === 0 ? (
              <section className="history-empty-card">
                <TrendingUp size={28} color="var(--text-2)" />
                <div style={{ fontSize: 15, fontWeight: 700 }}>
                  기록된 플리마켓 판매·반환 내역이 없습니다
                </div>
                <div style={{ fontSize: 12.5, color: "var(--text-1)", maxWidth: 520, lineHeight: 1.55 }}>
                  플리마켓에서 물품을 판매하면 <code>push-notifications</code> 로그에 구매자,
                  판매 품목, 정산 금액과 평판 변화가 자동으로 기록됩니다.
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center" }}>
                  {isTauri && logsDir.trim() && (
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={onRefreshFromDisk}
                    >
                      <RefreshCw size={13} />
                      <span>설정된 경로 지금 스캔</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={onOpenLogSettings}
                  >
                    <ScrollText size={13} />
                    <span>로그 연동 설정 열기</span>
                  </button>
                </div>
              </section>
            ) : (
              <>
                {/* 4 Flea KPI Cards */}
                <section className="kpi-strip history-kpi-strip">
                  <div className="kpi-card">
                    <div className="kpi-label">총 판매 수익</div>
                    <div className="kpi-value">
                      {fleaStats.totalRub > 0
                        ? formatCurrencyAmount(RUB_TPL, fleaStats.totalRub)
                        : fleaStats.totalUsd > 0
                          ? formatCurrencyAmount(USD_TPL, fleaStats.totalUsd)
                          : fleaStats.totalEur > 0
                            ? formatCurrencyAmount(EUR_TPL, fleaStats.totalEur)
                            : "0 ₽"}
                    </div>
                    <div className="kpi-sub">
                      {fleaStats.totalUsd > 0 || fleaStats.totalEur > 0
                        ? [
                            fleaStats.totalUsd > 0
                              ? formatCurrencyAmount(USD_TPL, fleaStats.totalUsd)
                              : null,
                            fleaStats.totalEur > 0
                              ? formatCurrencyAmount(EUR_TPL, fleaStats.totalEur)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")
                        : `루블 정산 기준 (${fleaStats.saleCount}건)`}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">판매 성사 · 평균 단가</div>
                    <div className="kpi-value">
                      {fleaStats.saleCount}
                      <small>건 판매</small>
                    </div>
                    <div className="kpi-sub">
                      반환 {fleaStats.returnCount}건 · 성사율 {fleaStats.sellRatePct}%
                      {fleaStats.avgRubPerSale != null
                        ? ` · 평균 ${formatCurrencyAmount(RUB_TPL, fleaStats.avgRubPerSale)}`
                        : ""}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">최고 매출 아이템</div>
                    <div className="kpi-value" style={{ fontSize: 16 }}>
                      {topFleaItem ? resolveItemInfo(topFleaItem.tpl).nameKo : "-"}
                    </div>
                    <div className="kpi-sub">
                      {topFleaItem
                        ? `${formatEntryPayout(
                            topFleaItem.totalRub,
                            topFleaItem.totalUsd,
                            topFleaItem.totalEur,
                          )} · ${topFleaItem.totalQty}개 (${topFleaItem.saleCount}회)`
                        : "판매 내역 없음"}
                    </div>
                  </div>

                  <div className="kpi-card">
                    <div className="kpi-label">플리마켓 평판</div>
                    <div className="kpi-value">
                      {fleaStats.latestRating
                        ? fleaStats.latestRating.rating.toFixed(2)
                        : "-"}
                    </div>
                    <div className="kpi-sub">
                      {fleaStats.latestRating
                        ? fleaStats.ratingDelta != null
                          ? `변화 ${fleaStats.ratingDelta >= 0 ? "+" : ""}${fleaStats.ratingDelta.toFixed(2)} (${fleaStats.ratingHistory.length}회 기록)`
                          : `최근 기록 (${fleaStats.latestRating.logTimestamp.slice(0, 16)})`
                        : "평판 변동 로그 없음"}
                    </div>
                  </div>
                </section>

                {/* Flea Charts Grid */}
                <section className="history-charts-grid">
                  <div className="history-panel-card">
                    <div className="history-panel-head">
                      <div className="history-panel-title">
                        <Award size={14} color="var(--accent)" />
                        <span>매출 상위 아이템 (TOP {fleaStats.topItems.length})</span>
                      </div>
                      <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                        총 판매 금액 기준
                      </span>
                    </div>

                    {fleaStats.topItems.length === 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-2)", padding: "12px 0" }}>
                        조건에 맞는 판매 아이템이 없습니다.
                      </div>
                    ) : (
                      <div className="history-map-bars">
                        {fleaStats.topItems.map((it) => {
                          const info = resolveItemInfo(it.tpl);
                          const score =
                            it.totalRub + it.totalUsd * 150 + it.totalEur * 165;
                          return (
                            <div key={it.tpl} className="flea-bar-row">
                              <div className="flea-bar-item">
                                {info.iconLink && (
                                  <img src={info.iconLink} alt="" width={20} height={20} />
                                )}
                                <span className="flea-bar-name" title={info.nameKo}>
                                  {info.nameKo}
                                </span>
                                <small>{it.totalQty}개</small>
                              </div>
                              <div className="history-bar-track">
                                <div
                                  className="history-bar-fill flea"
                                  style={{
                                    width: `${Math.max(5, (score / maxTopFleaRev) * 100)}%`,
                                  }}
                                />
                              </div>
                              <div className="flea-bar-val">
                                {formatEntryPayout(it.totalRub, it.totalUsd, it.totalEur)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  <div className="history-panel-card">
                    <div className="history-panel-head">
                      <div className="history-panel-title">
                        <TrendingUp size={14} color="var(--pmc)" />
                        <span>일자별 판매 수익 &amp; 평판 추이</span>
                      </div>
                      {fleaStats.dailySales.length > 0 && (
                        <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                          최근 {fleaStats.dailySales.length}일 기준 (₽)
                        </span>
                      )}
                    </div>

                    {fleaStats.dailySales.length === 0 ? (
                      <div style={{ fontSize: 12, color: "var(--text-2)", padding: "12px 0" }}>
                        표시할 일자 데이터가 없습니다.
                      </div>
                    ) : (
                      <div className="history-trend-chart">
                        {fleaStats.dailySales.map((d) => {
                          const barH = Math.round((d.totalRub / maxDailyRub) * 100);
                          return (
                            <div
                              key={d.date}
                              className="history-trend-col"
                              title={`${d.date}: 판매 ${d.saleCount}건 (${formatEntryPayout(
                                d.totalRub,
                                d.totalUsd,
                                d.totalEur,
                              )})${d.returnCount > 0 ? ` · 반환 ${d.returnCount}건` : ""}`}
                            >
                              <div className="history-trend-count">{d.saleCount}건</div>
                              <div className="history-trend-bar-wrap">
                                <div
                                  className="history-trend-bar-stack"
                                  style={{ height: `${Math.max(8, barH)}%` }}
                                >
                                  <div className="trend-seg flea" style={{ height: "100%" }} />
                                </div>
                              </div>
                              <div className="history-trend-date">{d.date.slice(5)}</div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {fleaStats.ratingHistory.length > 0 && (
                      <div className="flea-rating-strip">
                        <span className="flea-rating-label">평판 로그:</span>
                        <div className="flea-rating-nodes">
                          {fleaStats.ratingHistory.map((rt, i) => (
                            <span
                              key={rt.id}
                              className="flea-rating-node"
                              title={rt.logTimestamp}
                            >
                              {i > 0 && <span className="flea-rating-arrow">→</span>}
                              <strong>{rt.rating.toFixed(2)}</strong>
                              <small>{rt.logTimestamp.slice(5, 16)}</small>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </section>

                {/* Detailed Flea Sales Table */}
                <section className="history-panel-card history-table-card">
                  <div className="history-panel-head">
                    <div className="history-panel-title">
                      <TrendingUp size={14} color="var(--pmc)" />
                      <span>거래 상세 내역 ({filteredFleaEntries.length}건)</span>
                    </div>
                    {filteredFleaEntries.length > displayedFleaRows.length && (
                      <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                        최신 {displayedFleaRows.length}건 표시 중
                      </span>
                    )}
                  </div>

                  {filteredFleaEntries.length === 0 ? (
                    <div style={{ padding: "20px 0", textAlign: "center", color: "var(--text-2)", fontSize: 12.5 }}>
                      선택한 필터 또는 검색어에 해당하는 거래 내역이 없습니다.
                    </div>
                  ) : (
                    <div className="history-table-scroll">
                      <table className="history-table">
                        <thead>
                          <tr>
                            <th>시각</th>
                            <th>유형 / 모드</th>
                            <th>아이템</th>
                            <th>구매자</th>
                            <th>정산 금액</th>
                            <th>개당 단가</th>
                          </tr>
                        </thead>
                        <tbody>
                          {displayedFleaRows.map((row) => {
                            const info = resolveItemInfo(row.itemTpl);
                            const unitRub =
                              row.kind === "sale" && row.rub > 0 && row.itemCount > 1
                                ? Math.round(row.rub / row.itemCount)
                                : row.kind === "sale" && row.rub > 0
                                  ? row.rub
                                  : null;
                            return (
                              <tr key={row.id}>
                                <td className="mono">{row.logTimestamp.slice(0, 19)}</td>
                                <td>
                                  <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                                    <span className={`flea-sale-tag ${row.kind}`}>
                                      {row.kind === "sale" ? "판매 완료" : "미판매 반환"}
                                    </span>
                                    {row.gameMode !== "unknown" && (
                                      <span className={`quest-p-tag mode-${row.gameMode}`}>
                                        {row.gameMode.toUpperCase()}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td>
                                  <div className="flea-item-cell">
                                    {info.iconLink && (
                                      <img src={info.iconLink} alt="" width={22} height={22} />
                                    )}
                                    <span>{info.nameKo}</span>
                                    {row.itemCount > 1 && <strong>×{row.itemCount}</strong>}
                                    {row.kind === "return" && row.foundInRaid && (
                                      <span className="quest-p-tag submit">FIR</span>
                                    )}
                                  </div>
                                </td>
                                <td className="mono" style={{ color: "var(--text-1)" }}>
                                  {row.buyerNickname || "-"}
                                </td>
                                <td className="mono" style={{ color: row.kind === "sale" ? "var(--accent-bright)" : "var(--text-2)", fontWeight: 700 }}>
                                  {row.kind === "sale"
                                    ? formatEntryPayout(row.rub, row.usd, row.eur)
                                    : "물품 반환"}
                                </td>
                                <td className="mono" style={{ color: "var(--text-1)" }}>
                                  {unitRub != null
                                    ? formatCurrencyAmount(RUB_TPL, unitRub)
                                    : "-"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {filteredFleaEntries.length > displayedFleaRows.length && (
                    <div style={{ display: "flex", justifyContent: "center", paddingTop: 10 }}>
                      <button
                        type="button"
                        className="hud-pill-btn"
                        onClick={() => setFleaVisibleRows((v) => v + 50)}
                      >
                        더 보기 ({filteredFleaEntries.length - displayedFleaRows.length}건 남음)
                      </button>
                    </div>
                  )}
                </section>
              </>
            )}
          </>
        )}
      </div>
    </main>
  );
}
