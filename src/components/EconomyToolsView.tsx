import { useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRightLeft,
  Clock,
  Flame,
  Hammer,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Timer,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type {
  FleaMarketItem,
  FleaMarketSnapshot,
  HideoutStationSpec,
  HideoutTimerEntry,
  MarketGameMode,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import type { AggregatedNeededItem } from "../lib/neededItems";
import {
  evaluateBarters,
  evaluateCrafts,
  formatDurationKo,
  type EconomyCatalog,
} from "../lib/economyData";
import {
  CULTIST_THRESHOLD_HIGH_VALUE,
  CULTIST_THRESHOLD_QUEST,
  evaluateCultistTier,
  recommendCultistRecipes,
} from "../lib/cultistCircle";
import { formatRelativeTimeKo, formatRub } from "../lib/fleaMarket";
import { matchesKoreanQuery } from "../lib/search";

interface EconomyToolsViewProps {
  marketMode: MarketGameMode;
  snapshot: FleaMarketSnapshot | null;
  catalog: EconomyCatalog | null;
  loading: boolean;
  error: string | null;
  hasIntelCenterLv3: boolean;
  hideoutById: Record<string, HideoutStationSpec>;
  hideoutLevels: Record<string, number>;
  tradersById: Record<string, TraderInfo>;
  tasksById: Record<string, TarkovTask>;
  neededAggById: Record<string, AggregatedNeededItem>;
  activeTimerCount: number;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onRefresh: () => void;
  onOpenQuestDetail: (taskId: string) => void;
  onStartTimer: (entry: {
    kind: HideoutTimerEntry["kind"];
    label: string;
    durationSec: number;
    stationNameKo?: string | null;
    iconLink?: string | null;
  }) => void;
  onOpenTimersModal: () => void;
}

type EconomySubTab = "crafts" | "barters" | "cultist";
type CraftSort = "perHour" | "profit" | "roi" | "duration";
type BarterSort = "savings" | "sellProfit" | "costAsc";

export function EconomyToolsView({
  marketMode,
  snapshot,
  catalog,
  loading,
  error,
  hasIntelCenterLv3,
  hideoutById,
  hideoutLevels,
  tradersById,
  tasksById,
  neededAggById,
  activeTimerCount,
  onChangeMarketMode,
  onRefresh,
  onOpenQuestDetail,
  onStartTimer,
  onOpenTimersModal,
}: EconomyToolsViewProps) {
  const [subTab, setSubTab] = useState<EconomySubTab>("crafts");
  const [basis, setBasis] = useState<"lastLow" | "avg24h">("lastLow");
  const [maxTraderLevel, setMaxTraderLevel] = useState<number>(4);
  const [includeFlea, setIncludeFlea] = useState(true);
  const [query, setQuery] = useState("");

  // Craft filters
  const [stationFilter, setStationFilter] = useState<string>("all");
  const [onlyCraftable, setOnlyCraftable] = useState(false);
  const [onlyNeededCrafts, setOnlyNeededCrafts] = useState(false);
  const [craftSort, setCraftSort] = useState<CraftSort>("perHour");

  // Barter filters
  const [traderFilter, setTraderFilter] = useState<string>("all");
  const [onlyProfitableBarters, setOnlyProfitableBarters] = useState(false);
  const [barterSort, setBarterSort] = useState<BarterSort>("savings");

  // Cultist Circle simulator state (up to 5 slots)
  const [cultistTarget, setCultistTarget] = useState<number>(CULTIST_THRESHOLD_QUEST);
  const [cultistSlots, setCultistSlots] = useState<FleaMarketItem[]>([]);
  const [cultistSearch, setCultistSearch] = useState("");

  const evaluatedCrafts = useMemo(() => {
    if (!catalog || !snapshot) return [];
    return evaluateCrafts({
      catalog,
      snapshot,
      hideoutById,
      hideoutLevels,
      neededAggById,
      hasIntelCenterLv3,
      maxTraderLevel,
      includeFlea,
      basis,
    });
  }, [
    catalog,
    snapshot,
    hideoutById,
    hideoutLevels,
    neededAggById,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
  ]);

  const evaluatedBarters = useMemo(() => {
    if (!catalog || !snapshot) return [];
    return evaluateBarters({
      catalog,
      snapshot,
      neededAggById,
      hasIntelCenterLv3,
      maxTraderLevel,
      includeFlea,
      basis,
    });
  }, [
    catalog,
    snapshot,
    neededAggById,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
  ]);

  const stationOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of evaluatedCrafts) {
      map.set(c.stationId, c.stationNameKo);
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "ko"));
  }, [evaluatedCrafts]);

  const traderOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const b of evaluatedBarters) {
      map.set(b.traderId, tradersById[b.traderId]?.nameKo ?? b.traderId.slice(-6));
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "ko"));
  }, [evaluatedBarters, tradersById]);

  const filteredCrafts = useMemo(() => {
    const q = query.trim();
    const list = evaluatedCrafts.filter((c) => {
      if (stationFilter !== "all" && c.stationId !== stationFilter) return false;
      if (onlyCraftable && !c.canCraftNow) return false;
      if (onlyNeededCrafts && !c.isNeededForProgress) return false;
      if (q) {
        const fields = [
          c.productItem?.nameKo,
          c.productItem?.nameEn,
          c.productItem?.shortNameKo,
          c.stationNameKo,
          ...c.materials.flatMap((m) => [m.item?.nameKo, m.item?.nameEn]),
        ];
        if (!matchesKoreanQuery(q, fields)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (a.missingPrice !== b.missingPrice) return a.missingPrice ? 1 : -1;
      switch (craftSort) {
        case "profit":
          return b.netProfit - a.netProfit;
        case "roi":
          return b.roiPercent - a.roiPercent;
        case "duration":
          return a.durationSec - b.durationSec;
        default:
          return b.profitPerHour - a.profitPerHour;
      }
    });
  }, [evaluatedCrafts, stationFilter, onlyCraftable, onlyNeededCrafts, query, craftSort]);

  const filteredBarters = useMemo(() => {
    const q = query.trim();
    const list = evaluatedBarters.filter((b) => {
      if (b.minTraderLevel > maxTraderLevel) return false;
      if (traderFilter !== "all" && b.traderId !== traderFilter) return false;
      if (onlyProfitableBarters && b.savingsVsBuy <= 0 && b.bestSellProfit <= 0) return false;
      if (q) {
        const fields = [
          b.offeredItem?.nameKo,
          b.offeredItem?.nameEn,
          b.offeredItem?.shortNameKo,
          tradersById[b.traderId]?.nameKo,
          ...b.materials.flatMap((m) => [m.item?.nameKo, m.item?.nameEn]),
        ];
        if (!matchesKoreanQuery(q, fields)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (a.missingPrice !== b.missingPrice) return a.missingPrice ? 1 : -1;
      switch (barterSort) {
        case "sellProfit":
          return b.bestSellProfit - a.bestSellProfit;
        case "costAsc":
          return a.materialCost - b.materialCost;
        default:
          return b.savingsVsBuy - a.savingsVsBuy;
      }
    });
  }, [
    evaluatedBarters,
    maxTraderLevel,
    traderFilter,
    onlyProfitableBarters,
    query,
    barterSort,
    tradersById,
  ]);

  const cultistTier = useMemo(() => {
    const totalBase = cultistSlots.reduce((sum, it) => sum + (it.basePrice || 0), 0);
    return evaluateCultistTier(totalBase);
  }, [cultistSlots]);

  const cultistTotalBuyCost = useMemo(() => {
    if (!snapshot) return 0;
    return cultistSlots.reduce((sum, it) => {
      const traderBuy = it.buyFromTrader.find((o) => o.minTraderLevel <= maxTraderLevel)?.priceRUB;
      const fleaBuy =
        includeFlea && !it.isNoFlea
          ? basis === "avg24h"
            ? it.avg24hPrice || it.lastLowPrice || 0
            : it.lastLowPrice || it.avg24hPrice || 0
          : 0;
      const candidates = [traderBuy ?? 0, fleaBuy].filter((v) => v > 0);
      return sum + (candidates.length > 0 ? Math.min(...candidates) : 0);
    }, 0);
  }, [cultistSlots, snapshot, maxTraderLevel, includeFlea, basis]);

  const cultistRecommendations = useMemo(() => {
    if (!snapshot) return [];
    return recommendCultistRecipes(snapshot, {
      targetThreshold: cultistTarget,
      maxTraderLevel,
      includeFlea,
      basis,
      limit: 6,
    });
  }, [snapshot, cultistTarget, maxTraderLevel, includeFlea, basis]);

  const cultistSearchResults = useMemo(() => {
    if (!snapshot || !cultistSearch.trim()) return [];
    const q = cultistSearch.trim();
    return snapshot.items
      .filter((it) => it.basePrice > 0 && matchesKoreanQuery(q, [it.nameKo, it.nameEn, it.shortNameKo]))
      .sort((a, b) => b.basePrice - a.basePrice)
      .slice(0, 12);
  }, [snapshot, cultistSearch]);

  const formatSourceLabel = (source: string, traderId?: string, level?: number) => {
    if (source === "trader" && traderId) {
      const name = tradersById[traderId]?.nameKo ?? "상인";
      return `${name} LL${level ?? 1}`;
    }
    if (source === "flea") return "플리";
    return "가격없음";
  };

  return (
    <main className="economy-page">
      <div className="economy-inner">
        {/* Header Bar */}
        <section className="economy-header-card">
          <div className="economy-header-left">
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 19 }}>제작 · 바터 · 컬티스트 서클</h1>
              <div className="filter-pill-group">
                <button
                  type="button"
                  className={`toggle-pill ${marketMode === "regular" ? "active" : ""}`}
                  onClick={() => onChangeMarketMode("regular")}
                >
                  PVP
                </button>
                <button
                  type="button"
                  className={`toggle-pill ${marketMode === "pve" ? "active" : ""}`}
                  onClick={() => onChangeMarketMode("pve")}
                >
                  PVE
                </button>
              </div>
              {snapshot && (
                <span style={{ fontSize: 11.5, color: "var(--text-2)" }}>
                  시세 갱신: {formatRelativeTimeKo(snapshot.latestItemScanIso || snapshot.fetchedAtMs)}
                  {hasIntelCenterLv3 ? " · 정보센터 Lv3 수수료 할인 적용" : ""}
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 4 }}>
              실시간 {marketMode === "pve" ? "PvE" : "PvP"} 시세 + 상인 구매가 기준 (비소모 도구는 재료비에서 자동 제외)
            </div>
          </div>

          <div className="economy-header-controls">
            <div className="filter-pill-group" title="가격 기준">
              <button
                type="button"
                className={`toggle-pill ${basis === "lastLow" ? "active" : ""}`}
                onClick={() => setBasis("lastLow")}
              >
                현재 최저가
              </button>
              <button
                type="button"
                className={`toggle-pill ${basis === "avg24h" ? "active" : ""}`}
                onClick={() => setBasis("avg24h")}
              >
                24h 평균
              </button>
            </div>

            <div className="filter-pill-group" title="구매 가능 상인 최대 우호도">
              {[1, 2, 3, 4].map((lv) => (
                <button
                  key={lv}
                  type="button"
                  className={`toggle-pill ${maxTraderLevel === lv ? "active" : ""}`}
                  onClick={() => setMaxTraderLevel(lv)}
                >
                  LL{lv}
                </button>
              ))}
            </div>

            <label className="economy-inline-check">
              <input
                type="checkbox"
                checked={includeFlea}
                onChange={(e) => setIncludeFlea(e.target.checked)}
              />
              <span>플리 구매 포함</span>
            </label>

            <button
              type="button"
              className="hud-pill-btn"
              onClick={onOpenTimersModal}
            >
              <Timer size={14} />
              <span>타이머{activeTimerCount > 0 ? ` (${activeTimerCount})` : ""}</span>
            </button>

            <button
              type="button"
              className="hud-pill-btn"
              disabled={loading}
              onClick={onRefresh}
            >
              <RefreshCw size={14} className={loading ? "spin" : undefined} />
              <span>새로고침</span>
            </button>
          </div>
        </section>

        {/* Sub-tabs */}
        <div className="economy-subtabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "crafts"}
            className={`economy-subtab ${subTab === "crafts" ? "active" : ""}`}
            onClick={() => setSubTab("crafts")}
          >
            <Hammer size={14} />
            <span>제작 수익 ({evaluatedCrafts.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "barters"}
            className={`economy-subtab ${subTab === "barters" ? "active" : ""}`}
            onClick={() => setSubTab("barters")}
          >
            <ArrowRightLeft size={14} />
            <span>바터 계산기 ({evaluatedBarters.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "cultist"}
            className={`economy-subtab ${subTab === "cultist" ? "active" : ""}`}
            onClick={() => setSubTab("cultist")}
          >
            <Sparkles size={14} />
            <span>컬티스트 서클</span>
          </button>
        </div>

        {/* Loading / Error states */}
        {error && (
          <div className="economy-banner error">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        {(!snapshot || !catalog) && loading ? (
          <div className="economy-empty">
            <div className="spinner" />
            <div>실시간 제작·바터·플리 시세를 불러오는 중...</div>
          </div>
        ) : !snapshot || !catalog ? (
          <div className="economy-empty">
            <div>데이터를 불러오지 못했습니다. 새로고침을 눌러주세요.</div>
          </div>
        ) : subTab === "crafts" ? (
          <>
            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 220px", maxWidth: 320 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="결과물 또는 재료 검색..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button type="button" className="search-clear-btn" onClick={() => setQuery("")}>
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                className="economy-select"
                aria-label="제작 시설 필터"
                value={stationFilter}
                onChange={(e) => setStationFilter(e.target.value)}
              >
                <option value="all">전체 시설</option>
                {stationOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                className="economy-select"
                aria-label="제작 정렬"
                value={craftSort}
                onChange={(e) => setCraftSort(e.target.value as CraftSort)}
              >
                <option value="perHour">시간당 순수익순</option>
                <option value="profit">총 순수익순</option>
                <option value="roi">수익률(ROI)순</option>
                <option value="duration">제작 시간 짧은순</option>
              </select>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyCraftable}
                  onChange={(e) => setOnlyCraftable(e.target.checked)}
                />
                <span>내 하이드아웃 제작 가능만</span>
              </label>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyNeededCrafts}
                  onChange={(e) => setOnlyNeededCrafts(e.target.checked)}
                />
                <span>필요 FIR 아이템만</span>
              </label>
            </div>

            <div className="economy-list">
              {filteredCrafts.slice(0, 80).map((c) => (
                <div key={c.id} className={`economy-row-card ${c.netProfit > 0 && !c.missingPrice ? "is-positive" : ""}`}>
                  <div className="economy-row-top">
                    <div className="economy-item-head">
                      {c.productItem?.iconLink && (
                        <img
                          src={c.productItem.iconLink}
                          alt=""
                          className="economy-item-icon"
                          loading="lazy"
                        />
                      )}
                      <div>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <strong style={{ fontSize: 13.5 }}>
                            {c.productItem?.nameKo ?? c.productId.slice(-6)}
                          </strong>
                          {c.productCount > 1 && (
                            <span className="nav-sub-pill">×{c.productCount}</span>
                          )}
                          {c.isNeededForProgress && (
                            <span className="economy-badge fir">
                              FIR 필요 {c.neededRemainingCount}
                            </span>
                          )}
                          {!c.canCraftNow && (
                            <span className="economy-badge muted">
                              {c.stationNameKo} Lv{c.level} 필요
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 2 }}>
                          {c.stationNameKo} Lv{c.level} ·{" "}
                          <Clock size={11} style={{ verticalAlign: "-1px" }} />{" "}
                          {formatDurationKo(c.durationSec)} · 판매:{" "}
                          {c.sellTarget === "flea"
                            ? `플리 (수수료 -${formatRub(c.outputFee)})`
                            : c.sellTarget === "trader"
                              ? "상인"
                              : "불가"}
                        </div>
                      </div>
                    </div>

                    <div className="economy-metrics">
                      <div className="economy-metric">
                        <span className="metric-k">재료비</span>
                        <span className="metric-v">{formatRub(c.materialCost)}</span>
                      </div>
                      <div className="economy-metric">
                        <span className="metric-k">예상 순판매</span>
                        <span className="metric-v">{formatRub(c.outputNet)}</span>
                      </div>
                      <div className="economy-metric">
                        <span className="metric-k">순수익</span>
                        <span className={`metric-v ${c.netProfit >= 0 ? "pos" : "neg"}`}>
                          {c.missingPrice ? "가격 누락" : `${c.netProfit >= 0 ? "+" : ""}${formatRub(c.netProfit)}`}
                        </span>
                      </div>
                      <div className="economy-metric">
                        <span className="metric-k">시간당 수익</span>
                        <span className={`metric-v ${c.profitPerHour >= 0 ? "pos" : "neg"}`}>
                          {c.missingPrice ? "-" : `${c.profitPerHour >= 0 ? "+" : ""}${formatRub(c.profitPerHour)}/h`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="hud-pill-btn"
                        title="하이드아웃 타이머 시작"
                        onClick={() =>
                          onStartTimer({
                            kind: "craft",
                            label: `${c.productItem?.shortNameKo ?? c.productItem?.nameKo ?? "제작"} ×${c.productCount}`,
                            stationNameKo: `${c.stationNameKo} Lv${c.level}`,
                            iconLink: c.productItem?.iconLink ?? null,
                            durationSec: c.durationSec,
                          })
                        }
                      >
                        <Timer size={13} />
                        <span>타이머</span>
                      </button>
                    </div>
                  </div>

                  <div className="economy-req-row">
                    {c.materials.map((m, idx) => (
                      <span key={`${c.id}-m-${m.itemId}-${idx}`} className="economy-req-chip">
                        {m.item?.iconLink && <img src={m.item.iconLink} alt="" />}
                        <span>
                          {m.item?.shortNameKo ?? m.itemId.slice(-6)} ×{m.count}
                        </span>
                        <small>
                          {m.totalPriceRUB > 0
                            ? `${formatRub(m.totalPriceRUB)} (${formatSourceLabel(m.buySource, m.buyTraderId, m.buyTraderLevel)})`
                            : "가격 없음"}
                        </small>
                      </span>
                    ))}
                    {c.tools.map((t, idx) => (
                      <span key={`${c.id}-t-${t.itemId}-${idx}`} className="economy-req-chip is-tool">
                        <Wrench size={11} />
                        <span>{t.item?.shortNameKo ?? t.itemId.slice(-6)} (도구 · 비소모)</span>
                      </span>
                    ))}
                  </div>
                </div>
              ))}
              {filteredCrafts.length === 0 && (
                <div className="economy-empty">조건에 맞는 제작 레시피가 없습니다.</div>
              )}
            </div>
          </>
        ) : subTab === "barters" ? (
          <>
            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 220px", maxWidth: 320 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="교환품 또는 재료 검색..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                />
                {query && (
                  <button type="button" className="search-clear-btn" onClick={() => setQuery("")}>
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                className="economy-select"
                aria-label="상인 필터"
                value={traderFilter}
                onChange={(e) => setTraderFilter(e.target.value)}
              >
                <option value="all">전체 상인</option>
                {traderOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                className="economy-select"
                aria-label="바터 정렬"
                value={barterSort}
                onChange={(e) => setBarterSort(e.target.value as BarterSort)}
              >
                <option value="savings">직접 구매 대비 절약순</option>
                <option value="sellProfit">되팔기 수익순</option>
                <option value="costAsc">재료비 낮은순</option>
              </select>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyProfitableBarters}
                  onChange={(e) => setOnlyProfitableBarters(e.target.checked)}
                />
                <span>이득 바터만</span>
              </label>
            </div>

            <div className="economy-list">
              {filteredBarters.slice(0, 80).map((b) => {
                const traderName = tradersById[b.traderId]?.nameKo ?? b.traderId.slice(-6);
                const unlockTask = b.taskUnlockId ? tasksById[b.taskUnlockId] : null;
                return (
                  <div
                    key={b.id}
                    className={`economy-row-card ${(b.savingsVsBuy > 0 || b.bestSellProfit > 0) && !b.missingPrice ? "is-positive" : ""}`}
                  >
                    <div className="economy-row-top">
                      <div className="economy-item-head">
                        {b.offeredItem?.iconLink && (
                          <img
                            src={b.offeredItem.iconLink}
                            alt=""
                            className="economy-item-icon"
                            loading="lazy"
                          />
                        )}
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 13.5 }}>
                              {b.offeredItem?.nameKo ?? b.offeredId.slice(-6)}
                            </strong>
                            {b.offeredCount > 1 && (
                              <span className="nav-sub-pill">×{b.offeredCount}</span>
                            )}
                            {b.isNeededForProgress && (
                              <span className="economy-badge fir">
                                진행 필요 {b.neededRemainingCount}
                              </span>
                            )}
                            {unlockTask && (
                              <button
                                type="button"
                                className="economy-badge task-link"
                                onClick={() => onOpenQuestDetail(unlockTask.id)}
                              >
                                해금: {unlockTask.nameKo}
                              </button>
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 2 }}>
                            {traderName} LL{b.minTraderLevel}
                            {b.buyLimit ? ` · 리셋당 최대 ${b.buyLimit}회` : ""}
                          </div>
                        </div>
                      </div>

                      <div className="economy-metrics">
                        <div className="economy-metric">
                          <span className="metric-k">재료 총액</span>
                          <span className="metric-v">{formatRub(b.materialCost)}</span>
                        </div>
                        <div className="economy-metric">
                          <span className="metric-k">직접 구매가</span>
                          <span className="metric-v">
                            {b.directBuyPrice > 0 ? formatRub(b.directBuyPrice) : "-"}
                          </span>
                        </div>
                        <div className="economy-metric">
                          <span className="metric-k">절약액</span>
                          <span className={`metric-v ${b.savingsVsBuy >= 0 ? "pos" : "neg"}`}>
                            {b.directBuyPrice <= 0 || b.missingPrice
                              ? "-"
                              : `${b.savingsVsBuy >= 0 ? "+" : ""}${formatRub(b.savingsVsBuy)}`}
                          </span>
                        </div>
                        <div className="economy-metric">
                          <span className="metric-k">되팔기 차익</span>
                          <span className={`metric-v ${b.bestSellProfit >= 0 ? "pos" : "neg"}`}>
                            {b.bestSellTarget === "none" || b.missingPrice
                              ? "-"
                              : `${b.bestSellProfit >= 0 ? "+" : ""}${formatRub(b.bestSellProfit)}`}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="economy-req-row">
                      {b.materials.map((m, idx) => (
                        <span key={`${b.id}-m-${m.itemId}-${idx}`} className="economy-req-chip">
                          {m.item?.iconLink && <img src={m.item.iconLink} alt="" />}
                          <span>
                            {m.item?.shortNameKo ?? m.itemId.slice(-6)} ×{m.count}
                          </span>
                          <small>
                            {m.totalPriceRUB > 0
                              ? `${formatRub(m.totalPriceRUB)} (${formatSourceLabel(m.buySource, m.buyTraderId, m.buyTraderLevel)})`
                              : "가격 없음"}
                          </small>
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
              {filteredBarters.length === 0 && (
                <div className="economy-empty">조건에 맞는 바터가 없습니다.</div>
              )}
            </div>
          </>
        ) : (
          <div className="cultist-grid">
            {/* Left: 5-slot interactive simulator */}
            <section className="cultist-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15.5, display: "flex", alignItems: "center", gap: 6 }}>
                    <Sparkles size={16} color="var(--accent-bright)" />
                    <span>5슬롯 컬티스트 서클 시뮬레이터</span>
                  </h2>
                  <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 2 }}>
                    플리 가격이 아닌 <strong>아이템 기준가(Base Price)</strong> 합계로 보상 구간이 결정됩니다
                  </div>
                </div>
                {cultistSlots.length > 0 && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => setCultistSlots([])}
                  >
                    <Trash2 size={12} />
                    <span>비우기</span>
                  </button>
                )}
              </div>

              <div className="cultist-slots-row">
                {Array.from({ length: 5 }).map((_, idx) => {
                  const slot = cultistSlots[idx];
                  return slot ? (
                    <div key={`${slot.id}-${idx}`} className="cultist-slot filled">
                      <img src={slot.iconLink} alt="" className="cultist-slot-icon" />
                      <div className="cultist-slot-name" title={slot.nameKo}>
                        {slot.shortNameKo || slot.nameKo}
                      </div>
                      <div className="cultist-slot-base">{formatRub(slot.basePrice)}</div>
                      <button
                        type="button"
                        className="cultist-slot-remove"
                        aria-label="슬롯 제거"
                        onClick={() =>
                          setCultistSlots((prev) => prev.filter((_, i) => i !== idx))
                        }
                      >
                        <X size={11} />
                      </button>
                    </div>
                  ) : (
                    <div key={`empty-${idx}`} className="cultist-slot empty">
                      <Plus size={15} color="var(--text-2)" />
                      <span>슬롯 {idx + 1}</span>
                    </div>
                  );
                })}
              </div>

              <div className="cultist-meter-box">
                <div className="cultist-meter-nums">
                  <div>
                    <span className="metric-k">총 기준가 (Base Price)</span>
                    <div style={{ fontSize: 18, fontWeight: 800, color: cultistTier.tier === "quest_possible" ? "var(--pmc)" : cultistTier.tier === "high_value" ? "var(--accent-bright)" : "var(--text-0)" }}>
                      {formatRub(cultistTier.totalBasePrice)}
                    </div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <span className="metric-k">예상 구매 비용</span>
                    <div style={{ fontSize: 15, fontWeight: 700 }}>
                      {formatRub(cultistTotalBuyCost)}
                    </div>
                  </div>
                </div>

                <div className="cultist-gauge-track">
                  <div
                    className={`cultist-gauge-fill ${cultistTier.tier}`}
                    style={{ width: `${Math.min(100, (cultistTier.totalBasePrice / CULTIST_THRESHOLD_QUEST) * 100)}%` }}
                  />
                  <span
                    className="cultist-gauge-mark"
                    style={{ left: `${(CULTIST_THRESHOLD_HIGH_VALUE / CULTIST_THRESHOLD_QUEST) * 100}%` }}
                    title="350,000₽ (14시간 확정)"
                  />
                </div>
                <div className="cultist-gauge-labels">
                  <span>0₽</span>
                  <span>350,000₽ (14시간)</span>
                  <span>400,000₽ (6시간 25%)</span>
                </div>

                <div className={`cultist-tier-result ${cultistTier.tier}`}>
                  <strong>{cultistTier.timerLabelKo}</strong>
                  <span>{cultistTier.rewardSummaryKo}</span>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="hud-pill-btn accent"
                    onClick={() =>
                      onStartTimer({
                        kind: "cultist",
                        label: "컬티스트 서클 (6시간 · 퀘스트 보상)",
                        stationNameKo: "컬티스트 서클",
                        durationSec: 6 * 3600,
                      })
                    }
                  >
                    <Flame size={13} />
                    <span>6시간 타이머 시작</span>
                  </button>
                  <button
                    type="button"
                    className="hud-pill-btn"
                    onClick={() =>
                      onStartTimer({
                        kind: "cultist",
                        label: "컬티스트 서클 (14시간 · 고가치)",
                        stationNameKo: "컬티스트 서클",
                        durationSec: 14 * 3600,
                      })
                    }
                  >
                    <Clock size={13} />
                    <span>14시간 타이머 시작</span>
                  </button>
                </div>
              </div>

              {/* Add item manually */}
              <div>
                <div className="settings-section-label">희생 아이템 검색 추가</div>
                <div className="search-input-wrap" style={{ marginTop: 6 }}>
                  <Search size={14} className="search-input-icon" />
                  <input
                    type="text"
                    className="search-input"
                    style={{ height: 34, fontSize: 12.5 }}
                    placeholder="아이템 이름 검색 (예: MP5, SSD, 마크 열쇠...)"
                    value={cultistSearch}
                    onChange={(e) => setCultistSearch(e.target.value)}
                  />
                </div>
                {cultistSearchResults.length > 0 && (
                  <div className="cultist-search-list">
                    {cultistSearchResults.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        className="cultist-search-row"
                        disabled={cultistSlots.length >= 5}
                        onClick={() => {
                          setCultistSlots((prev) => (prev.length < 5 ? [...prev, it] : prev));
                        }}
                      >
                        <img src={it.iconLink} alt="" />
                        <span className="cultist-search-name">{it.nameKo}</span>
                        <span className="cultist-search-base">기준 {formatRub(it.basePrice)}</span>
                        <Plus size={13} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Right: Cheapest recommendations */}
            <section className="cultist-card">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 15.5 }}>최저가 자동 추천 조합</h2>
                  <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 2 }}>
                    현재 {marketMode === "pve" ? "PvE" : "PvP"} 시세 · LL{maxTraderLevel} 기준
                  </div>
                </div>
                <div className="filter-pill-group">
                  <button
                    type="button"
                    className={`toggle-pill ${cultistTarget === CULTIST_THRESHOLD_QUEST ? "active" : ""}`}
                    onClick={() => setCultistTarget(CULTIST_THRESHOLD_QUEST)}
                  >
                    400,000₽ 컷
                  </button>
                  <button
                    type="button"
                    className={`toggle-pill ${cultistTarget === CULTIST_THRESHOLD_HIGH_VALUE ? "active" : ""}`}
                    onClick={() => setCultistTarget(CULTIST_THRESHOLD_HIGH_VALUE)}
                  >
                    350,000₽ 컷
                  </button>
                </div>
              </div>

              <div className="cultist-rec-list">
                {cultistRecommendations.map((rec, idx) => (
                  <div key={rec.key} className="cultist-rec-card">
                    <div className="cultist-rec-head">
                      <span className="cultist-rank">#{idx + 1}</span>
                      <div className="cultist-rec-items">
                        {rec.slots.map((s) => (
                          <span key={s.item.id} className="economy-req-chip">
                            <img src={s.item.iconLink} alt="" />
                            <span>
                              {s.item.shortNameKo || s.item.nameKo} ×{s.count}
                            </span>
                            <small>
                              {formatSourceLabel(s.buySource, s.buyTraderId, s.buyTraderLevel)}
                            </small>
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="cultist-rec-foot">
                      <div style={{ fontSize: 12, color: "var(--text-1)" }}>
                        구매 비용 <strong style={{ color: "var(--text-0)" }}>{formatRub(rec.totalBuyCost)}</strong>
                        {" · "}기준가 <strong style={{ color: "var(--pmc)" }}>{formatRub(rec.totalBasePrice)}</strong>
                        {" · "}효율 <strong>{rec.efficiency.toFixed(2)}×</strong>
                      </div>
                      <button
                        type="button"
                        className="hud-pill-btn accent"
                        onClick={() => {
                          const expanded: FleaMarketItem[] = [];
                          for (const s of rec.slots) {
                            for (let k = 0; k < s.count; k++) expanded.push(s.item);
                          }
                          setCultistSlots(expanded.slice(0, 5));
                        }}
                      >
                        슬롯에 채우기
                      </button>
                    </div>
                  </div>
                ))}
                {cultistRecommendations.length === 0 && (
                  <div className="economy-empty">
                    현재 조건에서 추천 조합을 계산할 수 없습니다. 상인 레벨을 높이거나 플리 구매를 켜보세요.
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
