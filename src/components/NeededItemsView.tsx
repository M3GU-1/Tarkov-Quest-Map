import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Coins,
  Crown,
  ExternalLink,
  Home,
  LayoutGrid,
  List,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  FleaMarketSnapshot,
  HideoutStationSpec,
  MarketGameMode,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import {
  COLLECTOR_TASK_ID,
  aggregateNeededItems,
  formatCurrencyCount,
  type AggregatedNeededItem,
} from "../lib/neededItems";
import {
  evaluateSellStrategy,
  formatRelativeTimeKo,
  formatRub,
} from "../lib/fleaMarket";
import { matchesKoreanQuery } from "../lib/search";

interface NeededItemsViewProps {
  tasks: TarkovTask[];
  hideoutStations: HideoutStationSpec[];
  neededItemsById: Record<string, import("../types/tarkov").NeededItemMeta>;
  completedQuestIds: string[];
  completedObjectiveSet: Set<string>;
  hideoutLevels: Record<string, number>;
  marketMode: MarketGameMode;
  marketSnapshot: FleaMarketSnapshot | null;
  marketLoading: boolean;
  hasIntelCenterLv3: boolean;
  tradersById: Record<string, TraderInfo>;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onRefreshMarket: () => void;
  onOpenMarketView: () => void;
  onCompleteQuest: (taskId: string) => void;
  onToggleObjective: (objectiveId: string) => void;
  onSetHideoutLevel: (stationId: string, level: number) => void;
  onOpenProgressView: (tab: "quests" | "hideout") => void;
  onOpenQuestDetail: (taskId: string) => void;
  onOpenItemDetail?: (itemId: string) => void;
}

type SourceFilter =
  | "all"
  | "questGiveAndHideout"
  | "questGive"
  | "hideout"
  | "questPlant";
type SortMode =
  | "totalDesc"
  | "firDesc"
  | "questDesc"
  | "hideoutDesc"
  | "unitPriceDesc"
  | "totalCostDesc"
  | "nameAsc";

function ItemImage({
  localPath,
  remoteUrl,
  alt,
  size = 52,
}: {
  localPath?: string;
  remoteUrl?: string;
  alt: string;
  size?: number;
}) {
  const resolveInitial = () =>
    localPath
      ? localPath.startsWith("/")
        ? localPath
        : `/${localPath}`
      : remoteUrl || "";
  const [src, setSrc] = useState(resolveInitial);

  useEffect(() => {
    setSrc(resolveInitial());
  }, [localPath, remoteUrl]);

  if (!src) {
    return <Package size={Math.round(size * 0.5)} color="var(--text-2)" />;
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      onError={() => {
        if (remoteUrl && src !== remoteUrl) {
          setSrc(remoteUrl);
        }
      }}
    />
  );
}

export function NeededItemsView({
  tasks,
  hideoutStations,
  neededItemsById,
  completedQuestIds,
  completedObjectiveSet,
  hideoutLevels,
  marketMode,
  marketSnapshot,
  marketLoading,
  hasIntelCenterLv3,
  tradersById,
  onChangeMarketMode,
  onRefreshMarket,
  onOpenMarketView,
  onCompleteQuest,
  onToggleObjective,
  onSetHideoutLevel,
  onOpenProgressView,
  onOpenQuestDetail,
  onOpenItemDetail,
}: NeededItemsViewProps) {
  const [query, setQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("questGiveAndHideout");
  const [firOnly, setFirOnly] = useState(true);
  const [kappaOnly, setKappaOnly] = useState(false);
  const [includePlantAndMark, setIncludePlantAndMark] = useState(true);
  const [includeOptional, setIncludeOptional] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>("totalDesc");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [choicesOpen, setChoicesOpen] = useState(false);
  const [collectorOpen, setCollectorOpen] = useState(true);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  const completedSet = useMemo(() => new Set(completedQuestIds), [completedQuestIds]);

  const aggregation = useMemo(
    () =>
      aggregateNeededItems({
        tasks,
        hideoutStations,
        neededItemsById,
        completedQuestIds: completedSet,
        completedObjectiveIds: completedObjectiveSet,
        hideoutLevels,
        options: {
          kappaOnly,
          includePlantAndMark,
          includeOptional,
        },
      }),
    [
      tasks,
      hideoutStations,
      neededItemsById,
      completedSet,
      completedObjectiveSet,
      hideoutLevels,
      kappaOnly,
      includePlantAndMark,
      includeOptional,
    ],
  );

  const getRegularFilteredCounts = (entry: AggregatedNeededItem) => {
    const regGive = Math.max(0, entry.questGiveCount - entry.collectorFirCount);
    const regGiveFir = Math.max(0, entry.questGiveFirCount - entry.collectorFirCount);
    if (sourceFilter === "questGiveAndHideout") {
      return {
        total: regGive + entry.hideoutCount,
        fir: regGiveFir + entry.hideoutFirCount,
      };
    }
    if (sourceFilter === "questGive") {
      return { total: regGive, fir: regGiveFir };
    }
    if (sourceFilter === "hideout") {
      return { total: entry.hideoutCount, fir: entry.hideoutFirCount };
    }
    if (sourceFilter === "questPlant") {
      return { total: entry.questPlantCount, fir: entry.questPlantFirCount };
    }
    return {
      total: regGive + entry.questPlantCount + entry.hideoutCount,
      fir: regGiveFir + entry.questPlantFirCount + entry.hideoutFirCount,
    };
  };

  const showCollectorSection =
    sourceFilter === "all" ||
    sourceFilter === "questGiveAndHideout" ||
    sourceFilter === "questGive";

  const getFleaUnitPrice = (itemId: string): number => {
    const mi = marketSnapshot?.itemsById[itemId];
    if (!mi || mi.isNoFlea) return 0;
    return mi.lastLowPrice ?? mi.avg24hPrice ?? 0;
  };

  const marketBudget = useMemo(() => {
    if (!marketSnapshot) {
      return { nonFirRub: 0, totalRub: 0, pricedItems: 0 };
    }
    let nonFirRub = 0;
    let totalRub = 0;
    let pricedItems = 0;
    for (const entry of aggregation.items) {
      const mi = marketSnapshot.itemsById[entry.item.id];
      if (!mi || mi.isNoFlea) continue;
      const unit = mi.lastLowPrice ?? mi.avg24hPrice ?? 0;
      if (unit <= 0) continue;
      pricedItems += 1;
      const nonFirQty = Math.max(0, entry.totalCount - entry.totalFirCount);
      nonFirRub += nonFirQty * unit;
      totalRub += entry.totalCount * unit;
    }
    return { nonFirRub, totalRub, pricedItems };
  }, [marketSnapshot, aggregation.items]);

  const filteredItems = useMemo(() => {
    const out: AggregatedNeededItem[] = [];
    for (const entry of aggregation.items) {
      const counts = getRegularFilteredCounts(entry);
      if (counts.total <= 0) continue;
      if (firOnly && counts.fir <= 0) continue;
      if (
        query.trim() &&
        !matchesKoreanQuery(query, [
          entry.item.nameKo,
          entry.item.nameEn,
          entry.item.shortNameKo,
          entry.item.shortNameEn,
        ])
      ) {
        continue;
      }
      out.push(entry);
    }

    out.sort((a, b) => {
      const ca = getRegularFilteredCounts(a);
      const cb = getRegularFilteredCounts(b);
      if (sortMode === "firDesc") {
        return cb.fir - ca.fir || cb.total - ca.total || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      if (sortMode === "questDesc") {
        const qa =
          Math.max(0, a.questGiveCount - a.collectorFirCount) + a.questPlantCount;
        const qb =
          Math.max(0, b.questGiveCount - b.collectorFirCount) + b.questPlantCount;
        return qb - qa || cb.total - ca.total || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      if (sortMode === "hideoutDesc") {
        return (
          b.hideoutCount - a.hideoutCount ||
          cb.total - ca.total ||
          a.item.nameKo.localeCompare(b.item.nameKo)
        );
      }
      if (sortMode === "unitPriceDesc") {
        const pa = getFleaUnitPrice(a.item.id);
        const pb = getFleaUnitPrice(b.item.id);
        return pb - pa || cb.total - ca.total || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      if (sortMode === "totalCostDesc") {
        const costA = getFleaUnitPrice(a.item.id) * ca.total;
        const costB = getFleaUnitPrice(b.item.id) * cb.total;
        return costB - costA || cb.total - ca.total || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      if (sortMode === "nameAsc") {
        return a.item.nameKo.localeCompare(b.item.nameKo);
      }
      return cb.total - ca.total || cb.fir - ca.fir || a.item.nameKo.localeCompare(b.item.nameKo);
    });

    return out;
  }, [aggregation.items, sourceFilter, firOnly, query, sortMode, marketSnapshot]);

  const filteredCollectorItems = useMemo(() => {
    if (!showCollectorSection) return [];
    const out = aggregation.items.filter((entry) => {
      if (entry.collectorFirCount <= 0) return false;
      if (
        query.trim() &&
        !matchesKoreanQuery(query, [
          entry.item.nameKo,
          entry.item.nameEn,
          entry.item.shortNameKo,
          entry.item.shortNameEn,
        ])
      ) {
        return false;
      }
      return true;
    });

    out.sort((a, b) => {
      if (sortMode === "unitPriceDesc") {
        const pa = getFleaUnitPrice(a.item.id);
        const pb = getFleaUnitPrice(b.item.id);
        return pb - pa || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      if (sortMode === "totalCostDesc") {
        const costA = getFleaUnitPrice(a.item.id) * a.collectorFirCount;
        const costB = getFleaUnitPrice(b.item.id) * b.collectorFirCount;
        return costB - costA || a.item.nameKo.localeCompare(b.item.nameKo);
      }
      return a.item.nameKo.localeCompare(b.item.nameKo);
    });

    return out;
  }, [showCollectorSection, aggregation.items, query, sortMode, marketSnapshot]);

  const filteredChoices = useMemo(() => {
    if (sourceFilter === "hideout") return [];
    return aggregation.choiceObjectives.filter((c) => {
      if (
        (sourceFilter === "questGive" || sourceFilter === "questGiveAndHideout") &&
        c.kind !== "give"
      ) {
        return false;
      }
      if (sourceFilter === "questPlant" && c.kind !== "plant") return false;
      if (firOnly && !c.foundInRaid) return false;
      if (
        query.trim() &&
        !matchesKoreanQuery(query, [
          c.taskNameKo,
          c.taskNameEn,
          c.descriptionKo,
          ...c.sampleItems.map((i) => i.nameKo),
          ...c.sampleItems.map((i) => i.nameEn),
        ])
      ) {
        return false;
      }
      return true;
    });
  }, [aggregation.choiceObjectives, sourceFilter, firOnly, query]);

  const selectedEntry = useMemo(() => {
    if (!selectedItemId) return null;
    return (
      aggregation.items.find((x) => x.item.id === selectedItemId) ??
      aggregation.currencies.find((x) => x.item.id === selectedItemId) ??
      null
    );
  }, [selectedItemId, aggregation.items, aggregation.currencies]);

  const { stats } = aggregation;
  const completedQuestsCount = stats.totalQuests - stats.remainingQuests;
  const completedHideoutCount = stats.totalHideoutLevels - stats.remainingHideoutLevels;

  return (
    <main className="selector-page needed-page">
      <div className="selector-inner">
        {/* KPI Summary Strip */}
        <section className="kpi-strip" aria-label="남은 목표 및 필요 아이템 요약">
          <button
            type="button"
            className="kpi-card clickable"
            onClick={() => onOpenProgressView("quests")}
            title="클릭하여 퀘스트 완료 기록 관리"
          >
            <div className="kpi-label">남은 퀘스트</div>
            <div className="kpi-value">
              {stats.remainingQuests}
              <small> / {stats.totalQuests}</small>
            </div>
            <div className="kpi-sub">완료 {completedQuestsCount}개 제외됨</div>
          </button>

          <button
            type="button"
            className="kpi-card clickable"
            onClick={() => onOpenProgressView("hideout")}
            title="클릭하여 하이드아웃 시설 레벨 관리"
          >
            <div className="kpi-label">남은 하이드아웃</div>
            <div className="kpi-value">
              {stats.remainingHideoutLevels}
              <small> / {stats.totalHideoutLevels}</small>
            </div>
            <div className="kpi-sub">건설 완료 {completedHideoutCount}단계 제외됨</div>
          </button>

          <div className="kpi-card">
            <div className="kpi-label">남은 필요 아이템</div>
            <div className="kpi-value" style={{ color: "var(--accent-bright)" }}>
              {stats.uniqueItemCount}
              <small>종</small>
            </div>
            <div className="kpi-sub">
              총 수량 {stats.totalItemUnits.toLocaleString("ko-KR")}개 (화폐 제외)
            </div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">인레이드(FIR) 필수</div>
            <div className="kpi-value" style={{ color: "var(--pmc)" }}>
              {stats.totalFirUnits.toLocaleString("ko-KR")}
              <small>개</small>
            </div>
            <div className="kpi-sub">카드 클릭 시 사용처 확인 · 1클릭 완료</div>
          </div>

          <div className="kpi-card">
            <div className="kpi-label">
              예상 플리 구매비 ({marketMode === "pve" ? "PVE" : "PVP 영구"})
            </div>
            <div className="kpi-value" style={{ color: "#7dd3fc", fontSize: 20 }}>
              {marketSnapshot
                ? formatRub(marketBudget.nonFirRub)
                : marketLoading
                  ? "조회 중..."
                  : "-"}
            </div>
            <div className="kpi-sub">
              {marketSnapshot
                ? `비-FIR 구매 기준 · 전체 가치 ${formatRub(marketBudget.totalRub)}`
                : "플리 시세를 불러오면 예상 구매비가 계산됩니다"}
            </div>
          </div>
        </section>

        {/* Inline Flea Market Mode & Freshness Bar */}
        <section className="needed-market-bar" aria-label="플리마켓 시세 연동">
          <div className="needed-market-left">
            <div className="mode-segmented" role="group" aria-label="시세 게임 모드">
              <button
                type="button"
                className={`mode-seg-btn pve ${marketMode === "pve" ? "active pve" : ""}`}
                onClick={() => onChangeMarketMode("pve")}
              >
                PVE
              </button>
              <button
                type="button"
                className={`mode-seg-btn regular ${
                  marketMode === "regular" ? "active regular" : ""
                }`}
                onClick={() => onChangeMarketMode("regular")}
              >
                PVP 영구
              </button>
            </div>
            <span className="needed-market-status">
              <TrendingUp size={13} color="var(--pmc)" />
              {marketSnapshot ? (
                <span>
                  시세 갱신:{" "}
                  <strong>
                    {formatRelativeTimeKo(
                      marketSnapshot.latestItemScanIso ||
                        marketSnapshot.serverLastModified ||
                        marketSnapshot.fetchedAtMs,
                    )}
                  </strong>{" "}
                  ({marketBudget.pricedItems}종 시세 연결됨)
                </span>
              ) : marketLoading ? (
                <span>실시간 플리마켓 시세를 불러오는 중...</span>
              ) : (
                <span>시세 데이터 대기 중</span>
              )}
            </span>
          </div>

          <div style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="text-btn"
              disabled={marketLoading}
              onClick={onRefreshMarket}
            >
              <RefreshCw size={12} className={marketLoading ? "spin-icon" : ""} />
              <span>{marketLoading ? "갱신 중..." : "시세 새로고침"}</span>
            </button>
            <button
              type="button"
              className="text-btn"
              onClick={onOpenMarketView}
            >
              <span>전체 플리 시세 보기</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </section>

        {/* Currency Summary Strip */}
        {aggregation.currencies.length > 0 && (
          <section className="currency-strip" aria-label="필요 화폐 요약">
            <span className="currency-strip-title">
              <Coins size={14} color="var(--accent-bright)" />
              <span>필요 화폐 합계</span>
            </span>
            <div className="currency-chips">
              {aggregation.currencies.map((cur) => (
                <button
                  key={cur.item.id}
                  type="button"
                  className="currency-chip"
                  onClick={() => setSelectedItemId(cur.item.id)}
                  title={`${cur.item.nameKo} 상세 사용처 보기`}
                >
                  <ItemImage
                    localPath={cur.item.localIconPath}
                    remoteUrl={cur.item.iconLink}
                    alt={cur.item.nameKo}
                    size={22}
                  />
                  <strong>{formatCurrencyCount(cur.totalCount, cur.item.id)}</strong>
                  <span className="currency-chip-sub">
                    ({cur.item.shortNameKo})
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Filter / Search / Sort Toolbar */}
        <section className="needed-toolbar">
          <div className="needed-toolbar-top">
            <div className="search-input-wrap" style={{ flex: 1, minWidth: 240 }}>
              <Search size={16} color="var(--text-2)" />
              <input
                type="text"
                className="search-input"
                aria-label="필요 아이템 검색"
                placeholder="아이템명 검색 (한글 / 영문 / 초성, 예: 살레와, GPU, ㄱㅂ)..."
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="icon-btn-sm"
                  onClick={() => setQuery("")}
                  aria-label="검색어 지우기"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <select
              className="trader-select"
              aria-label="아이템 정렬"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
            >
              <option value="totalDesc">총 수량순</option>
              <option value="firDesc">인레이드(FIR) 수량순</option>
              <option value="questDesc">퀘스트 수량순</option>
              <option value="hideoutDesc">하이드아웃 수량순</option>
              <option value="unitPriceDesc">플리 시세 높은순</option>
              <option value="totalCostDesc">예상 총 비용순</option>
              <option value="nameAsc">이름순</option>
            </select>

            <div className="view-mode-toggle" role="group" aria-label="표시 방식">
              <button
                type="button"
                className={`view-mode-btn ${viewMode === "list" ? "active" : ""}`}
                onClick={() => setViewMode("list")}
                title="리스트 보기 (고밀도)"
              >
                <List size={13} />
                <span>리스트</span>
              </button>
              <button
                type="button"
                className={`view-mode-btn ${viewMode === "grid" ? "active" : ""}`}
                onClick={() => setViewMode("grid")}
                title="카드 보기"
              >
                <LayoutGrid size={13} />
                <span>카드</span>
              </button>
            </div>
          </div>

          <div className="needed-toolbar-bottom">
            <div className="filter-pill-group" role="group" aria-label="출처 필터">
              {(
                [
                  ["all", "전체"],
                  ["questGiveAndHideout", "퀘스트 제출&하이드아웃"],
                  ["questGive", "퀘스트 제출"],
                  ["hideout", "하이드아웃"],
                  ["questPlant", "퀘스트 설치/마커"],
                ] as [SourceFilter, string][]
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  className={`toggle-pill ${sourceFilter === val ? "active" : ""}`}
                  onClick={() => setSourceFilter(val)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="needed-toggles-row">
              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={firOnly}
                  onChange={(e) => setFirOnly(e.target.checked)}
                />
                <span>인레이드(FIR)만</span>
              </label>

              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={kappaOnly}
                  onChange={(e) => setKappaOnly(e.target.checked)}
                />
                <span>카파 필수만</span>
              </label>

              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={includePlantAndMark}
                  onChange={(e) => setIncludePlantAndMark(e.target.checked)}
                />
                <span>설치·마커 포함</span>
              </label>

              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={includeOptional}
                  onChange={(e) => setIncludeOptional(e.target.checked)}
                />
                <span>선택 목표 포함</span>
              </label>
            </div>
          </div>
        </section>

        {/* Empty State or Regular Items + Separated Collector Section */}
        {filteredItems.length === 0 && filteredCollectorItems.length === 0 ? (
          <div className="empty-state-box">
            <Sparkles size={24} color="var(--pmc)" />
            <strong>조건에 맞는 남은 필요 아이템이 없습니다</strong>
            <span style={{ fontSize: 12, color: "var(--text-1)" }}>
              검색어나 필터를 완화하거나 진행도 탭에서 퀘스트/하이드아웃 상태를 조정하세요.
            </span>
          </div>
        ) : (
          <>
            {filteredItems.length > 0 && (
              <>
                <div className="section-bar" style={{ marginTop: 14 }}>
                  <div className="section-bar-left">
                    <span>
                      {showCollectorSection ? "일반 필요 아이템 · " : "표시 중 "}
                      <strong>{filteredItems.length}종</strong> (총{" "}
                      {filteredItems
                        .reduce((acc, it) => acc + getRegularFilteredCounts(it).total, 0)
                        .toLocaleString("ko-KR")}
                      개)
                    </span>
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-1)" }}>
                    {showCollectorSection
                      ? "카파(수집가) 전용 FIR 항목은 아래 별도 영역에 분리 표시됩니다"
                      : "완료한 퀘스트 · 건설 완료한 하이드아웃 재료는 자동 제외됩니다"}
                  </div>
                </div>

                {viewMode === "list" ? (
                  <section className="needed-items-table" aria-label="필요 아이템 목록">
                    {filteredItems.map((entry) => {
                      const counts = getRegularFilteredCounts(entry);
                      const regGive = Math.max(0, entry.questGiveCount - entry.collectorFirCount);
                      const mi = marketSnapshot?.itemsById[entry.item.id];
                      const unit =
                        mi && !mi.isNoFlea
                          ? mi.lastLowPrice ?? mi.avg24hPrice ?? 0
                          : 0;
                      return (
                        <button
                          key={entry.item.id}
                          type="button"
                          className="needed-list-row"
                          onClick={() => setSelectedItemId(entry.item.id)}
                          title={`${entry.item.nameKo} (${entry.item.nameEn}) — 클릭하여 필요 퀘스트·은신처 보기`}
                        >
                          <div className="needed-list-left">
                            <div className="list-thumb-box">
                              <ItemImage
                                localPath={entry.item.localIconPath}
                                remoteUrl={entry.item.iconLink}
                                alt={entry.item.nameKo}
                                size={28}
                              />
                            </div>
                            <div className="list-item-names">
                              <span className="list-name-ko">{entry.item.nameKo}</span>
                              {entry.item.nameKo !== entry.item.nameEn && (
                                <span className="list-name-en">{entry.item.nameEn}</span>
                              )}
                            </div>
                          </div>

                          <div className="needed-list-sources">
                            {regGive > 0 && (
                              <span className="source-pill quest-give">
                                제출 ×{regGive}
                              </span>
                            )}
                            {entry.questPlantCount > 0 && (
                              <span className="source-pill quest-plant">
                                설치 ×{entry.questPlantCount}
                              </span>
                            )}
                            {entry.hideoutCount > 0 && (
                              <span className="source-pill hideout">
                                은신처 ×{entry.hideoutCount}
                              </span>
                            )}
                            {entry.collectorFirCount > 0 && (
                              <span
                                className="source-pill collector"
                                title="카파 최종 퀘스트 수집가(Collector)에도 FIR 1개 별도 필요"
                              >
                                카파 +{entry.collectorFirCount}
                              </span>
                            )}
                          </div>

                          <div className="needed-list-right">
                            {mi ? (
                              mi.isNoFlea ? (
                                <span className="list-price muted">플리 불가</span>
                              ) : unit > 0 ? (
                                <span className="list-price">
                                  {formatRub(unit)}
                                  {counts.total > 1 && (
                                    <small> · 총 {formatRub(unit * counts.total)}</small>
                                  )}
                                </span>
                              ) : null
                            ) : null}
                            {counts.fir > 0 && (
                              <span className="fir-tag-sm" title="Found in Raid 필수 수량">
                                FIR ×{counts.fir.toLocaleString("ko-KR")}
                              </span>
                            )}
                            <span className="list-total-qty">
                              ×{counts.total.toLocaleString("ko-KR")}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </section>
                ) : (
                  <section className="needed-items-grid" aria-label="필요 아이템 목록">
                    {filteredItems.map((entry) => {
                      const counts = getRegularFilteredCounts(entry);
                      const regGive = Math.max(0, entry.questGiveCount - entry.collectorFirCount);
                      return (
                        <button
                          key={entry.item.id}
                          type="button"
                          className="item-card"
                          onClick={() => setSelectedItemId(entry.item.id)}
                          title={`${entry.item.nameKo} (${entry.item.nameEn}) — 클릭하여 필요 퀘스트·은신처 보기`}
                        >
                          <div className="item-card-top">
                            <div className="item-thumb-box">
                              <ItemImage
                                localPath={entry.item.localIconPath}
                                remoteUrl={entry.item.iconLink}
                                alt={entry.item.nameKo}
                                size={54}
                              />
                              {counts.fir > 0 && (
                                <span className="fir-corner-badge" title="Found in Raid 필수 수량">
                                  FIR {counts.fir}
                                </span>
                              )}
                            </div>

                            <div className="item-qty-block">
                              <div className="item-total-qty">×{counts.total.toLocaleString("ko-KR")}</div>
                              {counts.fir > 0 && (
                                <div className="item-fir-sub">
                                  <Check size={10} /> FIR ×{counts.fir.toLocaleString("ko-KR")}
                                </div>
                              )}
                            </div>
                          </div>

                          <div className="item-card-names">
                            <div className="item-name-ko">{entry.item.nameKo}</div>
                            {entry.item.nameKo !== entry.item.nameEn && (
                              <div className="item-name-en">{entry.item.nameEn}</div>
                            )}
                          </div>

                          <div className="item-source-pills">
                            {regGive > 0 && (
                              <span className="source-pill quest-give">
                                제출 ×{regGive}
                              </span>
                            )}
                            {entry.questPlantCount > 0 && (
                              <span className="source-pill quest-plant">
                                설치 ×{entry.questPlantCount}
                              </span>
                            )}
                            {entry.hideoutCount > 0 && (
                              <span className="source-pill hideout">
                                은신처 ×{entry.hideoutCount}
                              </span>
                            )}
                            {entry.collectorFirCount > 0 && (
                              <span
                                className="source-pill collector"
                                title="카파 최종 퀘스트 수집가(Collector)에도 FIR 1개 별도 필요"
                              >
                                카파 +{entry.collectorFirCount}
                              </span>
                            )}
                          </div>

                          {marketSnapshot &&
                            (() => {
                              const mi = marketSnapshot.itemsById[entry.item.id];
                              if (!mi) return null;
                              const unit = !mi.isNoFlea
                                ? mi.lastLowPrice ?? mi.avg24hPrice ?? 0
                                : 0;
                              if (mi.isNoFlea) {
                                return (
                                  <div className="item-card-price-row muted">
                                    <span>플리 거래 불가</span>
                                    {mi.bestTraderOffer && (
                                      <span>상인 {formatRub(mi.bestTraderOffer.priceRUB)}</span>
                                    )}
                                  </div>
                                );
                              }
                              if (unit <= 0) return null;
                              return (
                                <div className="item-card-price-row">
                                  <span className="item-unit-price">{formatRub(unit)}</span>
                                  {counts.total > 1 && (
                                    <span className="item-sub-price">
                                      합계 {formatRub(unit * counts.total)}
                                    </span>
                                  )}
                                </div>
                              );
                            })()}
                        </button>
                      );
                    })}
                  </section>
                )}
              </>
            )}

            {showCollectorSection &&
              (filteredCollectorItems.length > 0 ||
                (stats.collectorTotalItems > 0 &&
                  !stats.collectorTaskCompleted &&
                  stats.collectorRemainingItems === 0 &&
                  !query.trim())) && (
                <section
                  className="collector-fir-section"
                  aria-label="카파 최종 퀘스트 수집가 FIR 아이템"
                >
                  <div className="collector-section-header">
                    <button
                      type="button"
                      className="collector-section-toggle"
                      onClick={() => setCollectorOpen((v) => !v)}
                    >
                      {collectorOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      <Crown size={15} color="#facc15" />
                      <strong>카파 최종 퀘스트 · 수집가 (Collector) FIR 아이템</strong>
                      <span className="collector-count-pill">
                        남은 {stats.collectorRemainingItems}/{stats.collectorTotalItems}종
                        {query.trim() ? ` · 검색 ${filteredCollectorItems.length}종` : ""}
                      </span>
                    </button>

                    <div className="collector-section-actions">
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => onOpenQuestDetail(COLLECTOR_TASK_ID)}
                        title="수집가(Collector) 퀘스트 세부 정보 보기"
                      >
                        <span>퀘스트 상세</span>
                      </button>
                      <button
                        type="button"
                        className="text-btn complete-action"
                        onClick={() => onCompleteQuest(COLLECTOR_TASK_ID)}
                        title="수집가(Collector) 퀘스트 전체 완료 기록"
                      >
                        <CheckCircle2 size={12} />
                        <span>수집가 완료</span>
                      </button>
                    </div>
                  </div>

                  {collectorOpen && (
                    filteredCollectorItems.length === 0 ? (
                      <div className="collector-ready-banner">
                        <span>모든 수집가(Collector) FIR 아이템 목표를 체크했습니다!</span>
                        <button
                          type="button"
                          className="text-btn complete-action"
                          onClick={() => onCompleteQuest(COLLECTOR_TASK_ID)}
                        >
                          <CheckCircle2 size={13} />
                          <span>수집가 퀘스트 완료 처리</span>
                        </button>
                      </div>
                    ) : viewMode === "list" ? (
                      <div className="collector-list-table">
                        {filteredCollectorItems.map((entry) => {
                          const nonCollectorTotal =
                            Math.max(0, entry.questGiveCount - entry.collectorFirCount) +
                            entry.questPlantCount +
                            entry.hideoutCount;
                          const primaryObjId = entry.collectorObjectiveIds[0];
                          const mi = marketSnapshot?.itemsById[entry.item.id];
                          const unit =
                            mi && !mi.isNoFlea
                              ? mi.lastLowPrice ?? mi.avg24hPrice ?? 0
                              : 0;
                          return (
                            <div
                              key={`collector-row:${entry.item.id}`}
                              className="collector-list-row"
                            >
                              {primaryObjId && (
                                <button
                                  type="button"
                                  className="collector-row-check-btn"
                                  onClick={() => onToggleObjective(primaryObjId)}
                                  title="이 Collector FIR 아이템 확보 · 목표 완료 체크"
                                  aria-label={`${entry.item.nameKo} Collector 목표 완료 체크`}
                                >
                                  <Check size={12} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="collector-list-main-btn"
                                onClick={() => setSelectedItemId(entry.item.id)}
                                title={`${entry.item.nameKo} (${entry.item.nameEn}) — 클릭하여 상세 내역 보기`}
                              >
                                <div className="needed-list-left">
                                  <div className="list-thumb-box">
                                    <ItemImage
                                      localPath={entry.item.localIconPath}
                                      remoteUrl={entry.item.iconLink}
                                      alt={entry.item.nameKo}
                                      size={28}
                                    />
                                  </div>
                                  <div className="list-item-names">
                                    <span className="list-name-ko">{entry.item.nameKo}</span>
                                    {entry.item.nameKo !== entry.item.nameEn && (
                                      <span className="list-name-en">{entry.item.nameEn}</span>
                                    )}
                                  </div>
                                </div>

                                <div className="needed-list-sources">
                                  <span className="source-pill collector">카파 Collector</span>
                                  {nonCollectorTotal > 0 && (
                                    <span
                                      className="source-pill other-use"
                                      title={`일반 퀘스트/하이드아웃에서도 총 ${nonCollectorTotal}개 필요`}
                                    >
                                      일반 +{nonCollectorTotal}
                                    </span>
                                  )}
                                </div>

                                <div className="needed-list-right">
                                  {mi ? (
                                    mi.isNoFlea ? (
                                      <span className="list-price muted">플리 불가</span>
                                    ) : unit > 0 ? (
                                      <span className="list-price">{formatRub(unit)}</span>
                                    ) : null
                                  ) : null}
                                  <span className="fir-tag-sm">
                                    FIR ×{entry.collectorFirCount}
                                  </span>
                                  <span className="list-total-qty">×{entry.collectorFirCount}</span>
                                </div>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="needed-items-grid collector-grid">
                        {filteredCollectorItems.map((entry) => {
                          const nonCollectorTotal =
                            Math.max(0, entry.questGiveCount - entry.collectorFirCount) +
                            entry.questPlantCount +
                            entry.hideoutCount;
                          const primaryObjId = entry.collectorObjectiveIds[0];
                          return (
                            <div
                              key={`collector:${entry.item.id}`}
                              className="item-card collector-card"
                            >
                              {primaryObjId && (
                                <button
                                  type="button"
                                  className="collector-item-check-btn"
                                  onClick={() => onToggleObjective(primaryObjId)}
                                  title="이 Collector FIR 아이템 확보 · 목표 완료 체크"
                                  aria-label={`${entry.item.nameKo} Collector 목표 완료 체크`}
                                >
                                  <Check size={12} />
                                </button>
                              )}
                              <button
                                type="button"
                                className="collector-card-main-btn"
                                onClick={() => setSelectedItemId(entry.item.id)}
                                title={`${entry.item.nameKo} (${entry.item.nameEn}) — 클릭하여 상세 내역 보기`}
                              >
                                <div className="item-card-top">
                                  <div className="item-thumb-box">
                                    <ItemImage
                                      localPath={entry.item.localIconPath}
                                      remoteUrl={entry.item.iconLink}
                                      alt={entry.item.nameKo}
                                      size={54}
                                    />
                                    <span
                                      className="fir-corner-badge"
                                      title="카파 Collector Found in Raid 필수"
                                    >
                                      FIR {entry.collectorFirCount}
                                    </span>
                                  </div>

                                  <div className="item-qty-block">
                                    <div className="item-total-qty">×{entry.collectorFirCount}</div>
                                    <div className="item-fir-sub">
                                      <Check size={10} /> FIR ×{entry.collectorFirCount}
                                    </div>
                                  </div>
                                </div>

                                <div className="item-card-names">
                                  <div className="item-name-ko">{entry.item.nameKo}</div>
                                  {entry.item.nameKo !== entry.item.nameEn && (
                                    <div className="item-name-en">{entry.item.nameEn}</div>
                                  )}
                                </div>

                                <div className="item-source-pills">
                                  <span className="source-pill collector">카파 Collector</span>
                                  {nonCollectorTotal > 0 && (
                                    <span
                                      className="source-pill other-use"
                                      title={`일반 퀘스트/하이드아웃에서도 총 ${nonCollectorTotal}개 필요`}
                                    >
                                      일반 +{nonCollectorTotal}
                                    </span>
                                  )}
                                </div>

                                {marketSnapshot &&
                                  (() => {
                                    const mi = marketSnapshot.itemsById[entry.item.id];
                                    if (!mi) return null;
                                    const unit = !mi.isNoFlea
                                      ? mi.lastLowPrice ?? mi.avg24hPrice ?? 0
                                      : 0;
                                    if (mi.isNoFlea) {
                                      return (
                                        <div className="item-card-price-row muted">
                                          <span>플리 거래 불가</span>
                                          {mi.bestTraderOffer && (
                                            <span>상인 {formatRub(mi.bestTraderOffer.priceRUB)}</span>
                                          )}
                                        </div>
                                      );
                                    }
                                    if (unit <= 0) return null;
                                    return (
                                      <div className="item-card-price-row">
                                        <span className="item-unit-price">{formatRub(unit)}</span>
                                      </div>
                                    );
                                  })()}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )
                  )}
                </section>
              )}
          </>
        )}

        {/* Multi-choice / Category Hand-in Objectives (kept separate so items aren't inflated) */}
        {filteredChoices.length > 0 && (
          <section className="choice-section">
            <button
              type="button"
              className="choice-collapse-header"
              onClick={() => setChoicesOpen((v) => !v)}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                {choicesOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                <strong>범주 · 선택 제출 퀘스트 항목 ({filteredChoices.length}건)</strong>
                <span style={{ fontSize: 11.5, color: "var(--text-1)", fontWeight: 500 }}>
                  여러 후보 중 골라서 제출하는 목표 (위 개별 아이템 수량 중복 합산 제외)
                </span>
              </span>
            </button>

            {choicesOpen && (
              <div className="choice-list">
                {filteredChoices.map((ch) => (
                  <div key={ch.id} className="choice-row">
                    <div className="choice-thumbs">
                      {ch.sampleItems.map((si) => (
                        <span key={si.id} className="choice-mini-thumb" title={si.nameKo}>
                          <ItemImage
                            localPath={si.localIconPath}
                            remoteUrl={si.iconLink}
                            alt={si.nameKo}
                            size={26}
                          />
                        </span>
                      ))}
                      {ch.optionCount > ch.sampleItems.length && (
                        <span className="choice-more-cnt">
                          +{ch.optionCount - ch.sampleItems.length}
                        </span>
                      )}
                    </div>

                    <div className="choice-info">
                      <div className="choice-title">
                        <button
                          type="button"
                          className="quest-name-link"
                          onClick={() => onOpenQuestDetail(ch.taskId)}
                          title="클릭하여 퀘스트 세부 내용 보기"
                        >
                          {ch.taskNameKo}
                        </button>
                        <span className="choice-trader">{ch.traderNameKo}</span>
                        {ch.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                        <span className="qty-tag-sm">×{ch.count}</span>
                      </div>
                      <div className="choice-desc">{ch.descriptionKo}</div>
                    </div>

                    <button
                      type="button"
                      className="text-btn complete-action"
                      onClick={() => onCompleteQuest(ch.taskId)}
                      title="이 퀘스트 완료 처리"
                    >
                      <CheckCircle2 size={13} />
                      <span>완료</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      {/* Item Breakdown Modal */}
      {selectedEntry && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedItemId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={selectedEntry.item.nameKo}
        >
          <div
            className="modal-panel item-breakdown-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="breakdown-header">
              <div className="breakdown-title-wrap">
                <div
                  className="item-thumb-box clickable"
                  style={{ width: 62, height: 62 }}
                  title="큰 이미지 및 상세 스펙 보기"
                  onClick={() => onOpenItemDetail?.(selectedEntry.item.id)}
                >
                  <ItemImage
                    localPath={selectedEntry.item.localIconPath}
                    remoteUrl={selectedEntry.item.iconLink}
                    alt={selectedEntry.item.nameKo}
                    size={54}
                  />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17 }}>{selectedEntry.item.nameKo}</h2>
                  {selectedEntry.item.nameKo !== selectedEntry.item.nameEn && (
                    <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                      {selectedEntry.item.nameEn}
                    </div>
                  )}
                  <div className="breakdown-badges">
                    <span className="qty-tag-sm">
                      전체{" "}
                      {selectedEntry.item.isCurrency
                        ? formatCurrencyCount(selectedEntry.totalCount, selectedEntry.item.id)
                        : `×${selectedEntry.totalCount.toLocaleString("ko-KR")}`}
                    </span>
                    {selectedEntry.totalFirCount > 0 && (
                      <span className="fir-tag-sm">FIR ×{selectedEntry.totalFirCount}</span>
                    )}
                    {onOpenItemDetail && (
                      <button
                        type="button"
                        className="economy-badge task-link"
                        onClick={() => onOpenItemDetail(selectedEntry.item.id)}
                      >
                        큰 이미지 · 스펙
                      </button>
                    )}
                    {selectedEntry.item.wikiLink && (
                      <a
                        href={selectedEntry.item.wikiLink}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          fontSize: 11.5,
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        Wiki <ExternalLink size={11} />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              <button
                type="button"
                className="icon-btn-sm"
                onClick={() => setSelectedItemId(null)}
                aria-label="상세 닫기"
              >
                <X size={16} />
              </button>
            </div>

            {marketSnapshot &&
              marketSnapshot.itemsById[selectedEntry.item.id] &&
              (() => {
                const mi = marketSnapshot.itemsById[selectedEntry.item.id];
                const strat = evaluateSellStrategy(
                  mi,
                  marketSnapshot,
                  hasIntelCenterLv3,
                  "lastLow",
                );
                const nonFirQty = Math.max(
                  0,
                  selectedEntry.totalCount - selectedEntry.totalFirCount,
                );
                const bestTraderName =
                  mi.bestTraderOffer && tradersById[mi.bestTraderOffer.traderId]?.nameKo
                    ? tradersById[mi.bestTraderOffer.traderId].nameKo
                    : "상인";
                return (
                  <div className="breakdown-market-strip">
                    <span className={`nav-sub-pill mode-${marketMode}`}>
                      {marketMode === "pve" ? "PVE" : "PVP 영구"}
                    </span>
                    {mi.isNoFlea ? (
                      <span style={{ color: "var(--text-1)" }}>플리 거래 불가</span>
                    ) : (
                      <>
                        <span>
                          플리 최저:{" "}
                          <strong>
                            {mi.lastLowPrice ? formatRub(mi.lastLowPrice) : "-"}
                          </strong>
                        </span>
                        <span>
                          24h 평균:{" "}
                          <strong>
                            {mi.avg24hPrice ? formatRub(mi.avg24hPrice) : "-"}
                          </strong>
                        </span>
                        {nonFirQty > 0 && strat.fleaGross > 0 && !selectedEntry.item.isCurrency && (
                          <span>
                            예상 구매비 (비-FIR ×{nonFirQty}):{" "}
                            <strong style={{ color: "#7dd3fc" }}>
                              {formatRub(strat.fleaGross * nonFirQty)}
                            </strong>
                          </span>
                        )}
                      </>
                    )}
                    {strat.recommendation !== "none" && (
                      <span
                        className={`market-rec-pill ${strat.recommendation}`}
                        style={{ marginLeft: "auto" }}
                      >
                        {strat.recommendation === "flea"
                          ? `플리 추천 (실수령 ${formatRub(strat.fleaNet)})`
                          : `${bestTraderName} 추천 (${formatRub(strat.traderPrice)})`}
                      </span>
                    )}
                  </div>
                );
              })()}

            <div className="breakdown-body">
              {selectedEntry.questBreakdown.length > 0 && (
                <div className="breakdown-section">
                  <div className="breakdown-section-title">
                    <Package size={14} color="var(--accent-bright)" />
                    <span>퀘스트 필요 내역 ({selectedEntry.questBreakdown.length}건)</span>
                  </div>
                  <div className="breakdown-list">
                    {selectedEntry.questBreakdown.map((qb) => (
                      <div key={`${qb.taskId}:${qb.objectiveId}`} className="breakdown-row">
                        <div className="breakdown-row-main">
                          <div className="breakdown-row-head">
                            <button
                              type="button"
                              className="quest-name-link"
                              onClick={() => onOpenQuestDetail(qb.taskId)}
                              title="클릭하여 퀘스트 세부 내용 보기"
                            >
                              {qb.taskNameKo}
                            </button>
                            <span className="breakdown-sub-chip">{qb.traderNameKo}</span>
                            <span
                              className={`source-pill ${
                                qb.kind === "give" ? "quest-give" : "quest-plant"
                              }`}
                            >
                              {qb.kind === "give"
                                ? "제출"
                                : qb.kind === "mark"
                                  ? "마커"
                                  : "설치"}
                            </span>
                            {qb.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                            {qb.isCollector && (
                              <span className="source-pill collector">카파 Collector</span>
                            )}
                            {qb.optional && (
                              <span className="breakdown-sub-chip">선택</span>
                            )}
                          </div>
                          <div className="breakdown-row-desc">{qb.descriptionKo}</div>
                        </div>

                        <div className="breakdown-row-right">
                          <strong style={{ fontSize: 13 }}>
                            {selectedEntry.item.isCurrency
                              ? formatCurrencyCount(qb.count, selectedEntry.item.id)
                              : `×${qb.count}`}
                          </strong>
                          {qb.isCollector ? (
                            <button
                              type="button"
                              className="text-btn complete-action"
                              onClick={() => onToggleObjective(qb.objectiveId)}
                              title="이 Collector 세부 항목만 완료 체크"
                            >
                              <Check size={12} />
                              <span>항목 완료</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="text-btn complete-action"
                              onClick={() => onCompleteQuest(qb.taskId)}
                              title="이 퀘스트를 완료 목록에 기록"
                            >
                              <CheckCircle2 size={12} />
                              <span>완료</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selectedEntry.hideoutBreakdown.length > 0 && (
                <div className="breakdown-section">
                  <div className="breakdown-section-title">
                    <Home size={14} color="var(--shared)" />
                    <span>하이드아웃 필요 내역 ({selectedEntry.hideoutBreakdown.length}건)</span>
                  </div>
                  <div className="breakdown-list">
                    {selectedEntry.hideoutBreakdown.map((hb) => (
                      <div key={`${hb.stationId}:${hb.level}`} className="breakdown-row">
                        <div className="breakdown-row-main" style={{ display: "flex", alignItems: "center", gap: 9 }}>
                          <ItemImage
                            localPath={hb.stationLocalIconPath}
                            remoteUrl={hb.stationImageLink}
                            alt={hb.stationNameKo}
                            size={28}
                          />
                          <div>
                            <div className="breakdown-row-head">
                              <strong>
                                {hb.stationNameKo} Lv.{hb.level}
                              </strong>
                              {hb.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                            </div>
                            {hb.stationNameKo !== hb.stationNameEn && (
                              <div className="breakdown-row-desc">{hb.stationNameEn}</div>
                            )}
                          </div>
                        </div>

                        <div className="breakdown-row-right">
                          <strong style={{ fontSize: 13 }}>
                            {selectedEntry.item.isCurrency
                              ? formatCurrencyCount(hb.count, selectedEntry.item.id)
                              : `×${hb.count}`}
                          </strong>
                          <button
                            type="button"
                            className="text-btn complete-action"
                            onClick={() => onSetHideoutLevel(hb.stationId, hb.level)}
                            title={`${hb.stationNameKo} Lv.${hb.level} 건설 완료로 기록`}
                          >
                            <Check size={12} />
                            <span>Lv.{hb.level} 완료</span>
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
