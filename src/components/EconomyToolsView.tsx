import { useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Flame,
  Hammer,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Timer,
  Trash2,
  TrendingUp,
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
  activityTierRank,
  evaluateBarters,
  evaluateCrafts,
  evaluateTraderFlips,
  formatDurationKo,
  type EconomyCatalog,
  type MarketActivityInfo,
} from "../lib/economyData";
import {
  CULTIST_THRESHOLD_HIGH_VALUE,
  CULTIST_THRESHOLD_QUEST,
  evaluateCultistTier,
  recommendCultistRecipes,
} from "../lib/cultistCircle";
import {
  CULTIST_FIXED_RECIPES,
  CULTIST_RECIPE_CATEGORY_LABELS,
  evaluateFixedCultistRecipes,
  matchFixedCultistRecipe,
  type CultistRecipeCategory,
} from "../lib/cultistRecipes";
import {
  fetchItemPriceHistory,
  formatRelativeTimeKo,
  formatRub,
  type ItemPriceHistoryPoint,
} from "../lib/fleaMarket";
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
  completedQuestIds?: string[];
  usedCultistRecipeIds?: string[];
  activeTimerCount: number;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onRefresh: () => void;
  onOpenQuestDetail: (taskId: string) => void;
  onOpenItemDetail?: (itemId: string) => void;
  onStartTimer: (entry: {
    kind: HideoutTimerEntry["kind"];
    label: string;
    durationSec: number;
    stationNameKo?: string | null;
    iconLink?: string | null;
  }) => void;
  onOpenTimersModal: () => void;
  onToggleCultistRecipeUsed?: (recipeId: string) => void;
}

type EconomySubTab = "crafts" | "barters" | "flips" | "cultist";
type CraftSort = "perHour" | "profit" | "roi" | "duration";
type BarterSort = "savings" | "sellProfit" | "costAsc";
type FlipSort = "activeProfit" | "unitProfit" | "restockProfit" | "roi" | "offersDesc";

function formatActivityTooltip(act: MarketActivityInfo): string {
  const scanStr =
    act.scanAgeMin === null
      ? "스캔 시각 없음"
      : act.scanAgeMin < 1
        ? "방금 스캔"
        : `${act.scanAgeMin}분 전 스캔`;
  const spikeStr = act.spikeRatio !== 1 ? ` · 최저/평균 ${act.spikeRatio.toFixed(2)}×` : "";
  return `활발도 ${act.score}점 (${act.labelKo}) · 매물 ${act.offerCount}개 · ${scanStr}${spikeStr}`;
}

function FlipHistoryDrawer({
  state,
}: {
  state: { loading: boolean; error: string | null; points: ItemPriceHistoryPoint[] } | undefined;
}) {
  if (!state || state.loading) {
    return (
      <div className="flip-history-drawer">
        <div className="flip-history-loading">최근 시세 및 매물 수 이력을 불러오는 중...</div>
      </div>
    );
  }
  if (state.error) {
    return (
      <div className="flip-history-drawer">
        <div className="flip-history-error">{state.error}</div>
      </div>
    );
  }
  if (state.points.length === 0) {
    return (
      <div className="flip-history-drawer">
        <div className="flip-history-loading">표시할 시세 이력이 아직 없습니다.</div>
      </div>
    );
  }

  const nowMs = Date.now();
  const h24Points = state.points.filter((p) => nowMs - p.timestamp <= 24 * 3600 * 1000);
  const h72Points = state.points.filter((p) => nowMs - p.timestamp <= 72 * 3600 * 1000);
  const chartPoints = (h72Points.length >= 2 ? h72Points : state.points).slice(-96);

  const avgOffers = (arr: ItemPriceHistoryPoint[]) =>
    arr.length > 0
      ? Math.round((arr.reduce((s, p) => s + p.offerCount, 0) / arr.length) * 10) / 10
      : null;

  const avgOffers24 = avgOffers(h24Points);
  const avgOffers72 = avgOffers(h72Points);

  const prices = chartPoints.map((p) => (p.priceMin > 0 ? p.priceMin : p.price));
  const minPrice = Math.min(...prices);
  const maxPrice = Math.max(...prices);
  const priceSpan = maxPrice - minPrice;
  const maxOffers = Math.max(1, ...chartPoints.map((p) => p.offerCount));

  const W = 360;
  const H = 64;
  const padX = 4;
  const padTop = 6;
  const padBottom = 4;
  const usableW = W - padX * 2;
  const usableH = H - padTop - padBottom;

  const stepX = chartPoints.length > 1 ? usableW / (chartPoints.length - 1) : 0;
  const barWidth = Math.max(2, Math.min(8, chartPoints.length > 1 ? (usableW / chartPoints.length) * 0.72 : 8));

  const linePoints = chartPoints
    .map((p, i) => {
      const val = p.priceMin > 0 ? p.priceMin : p.price;
      const x = chartPoints.length > 1 ? padX + i * stepX : W / 2;
      const norm = priceSpan > 0 ? (val - minPrice) / priceSpan : 0.5;
      const y = padTop + (1 - norm) * (usableH - 12);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div className="flip-history-drawer">
      <div className="flip-history-stats">
        <span>
          24h 평균 매물 <strong>{avgOffers24 !== null ? `${avgOffers24}개` : "-"}</strong>
        </span>
        <span>
          72h 평균 매물 <strong>{avgOffers72 !== null ? `${avgOffers72}개` : "-"}</strong>
        </span>
        <span>
          최저가 <strong>{formatRub(minPrice)}</strong>
        </span>
        <span>
          최고가 <strong>{formatRub(maxPrice)}</strong>
        </span>
        <span>
          스냅샷 <strong>{chartPoints.length}회</strong>
        </span>
      </div>

      <svg
        className="flip-sparkline-svg"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        role="img"
        aria-label="시세 및 매물 수 추이 그래프"
      >
        {chartPoints.map((p, i) => {
          const xCenter = chartPoints.length > 1 ? padX + i * stepX : W / 2;
          const barH = (p.offerCount / maxOffers) * 20;
          return (
            <rect
              key={`${p.timestamp}-${i}`}
              x={(xCenter - barWidth / 2).toFixed(1)}
              y={(H - padBottom - barH).toFixed(1)}
              width={barWidth.toFixed(1)}
              height={Math.max(1, barH).toFixed(1)}
              fill="rgba(82, 183, 136, 0.28)"
            />
          );
        })}
        {chartPoints.length >= 2 ? (
          <polyline
            fill="none"
            stroke="var(--accent-bright)"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={linePoints}
          />
        ) : (
          <circle
            cx={W / 2}
            cy={padTop + (usableH - 12) / 2}
            r="3"
            fill="var(--accent-bright)"
          />
        )}
      </svg>
      <div className="flip-history-legend">
        <span>노란 선: 플리 최저가 추이</span>
        <span>초록 막대: 시점별 매물 수 (offerCount)</span>
      </div>
    </div>
  );
}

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
  completedQuestIds,
  usedCultistRecipeIds,
  activeTimerCount,
  onChangeMarketMode,
  onRefresh,
  onOpenQuestDetail,
  onOpenItemDetail,
  onStartTimer,
  onOpenTimersModal,
  onToggleCultistRecipeUsed,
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
  const [prioritizeActiveCrafts, setPrioritizeActiveCrafts] = useState(false);
  const [craftSort, setCraftSort] = useState<CraftSort>("perHour");

  // Barter filters
  const [traderFilter, setTraderFilter] = useState<string>("all");
  const [onlyProfitableBarters, setOnlyProfitableBarters] = useState(false);
  const [prioritizeActiveBarters, setPrioritizeActiveBarters] = useState(false);
  const [barterSort, setBarterSort] = useState<BarterSort>("savings");

  // Trader -> Flea flip filters
  const [flipTraderFilter, setFlipTraderFilter] = useState<string>("all");
  const [flipSort, setFlipSort] = useState<FlipSort>("activeProfit");
  const [flipMinOffers, setFlipMinOffers] = useState<number>(0);
  const [onlyProfitableFlips, setOnlyProfitableFlips] = useState(true);
  const [excludeSpikeTraps, setExcludeSpikeTraps] = useState(true);
  const [excludeGunsAndPresets, setExcludeGunsAndPresets] = useState(true);
  const [conservativeSellPrice, setConservativeSellPrice] = useState(false);
  const [onlyUnlockedFlips, setOnlyUnlockedFlips] = useState(false);
  const [expandedHistoryItemId, setExpandedHistoryItemId] = useState<string | null>(null);
  const [historyCache, setHistoryCache] = useState<
    Record<string, { loading: boolean; error: string | null; points: ItemPriceHistoryPoint[] }>
  >({});

  const completedQuestSet = useMemo(
    () => new Set(completedQuestIds ?? []),
    [completedQuestIds],
  );

  // Cultist Circle simulator state (up to 5 slots)
  const [cultistTarget, setCultistTarget] = useState<number>(CULTIST_THRESHOLD_QUEST);
  const [cultistSlots, setCultistSlots] = useState<FleaMarketItem[]>([]);
  const [cultistSearch, setCultistSearch] = useState("");
  const [useSacredAmulet, setUseSacredAmulet] = useState(false);
  const [recipeCategoryFilter, setRecipeCategoryFilter] = useState<
    "all" | "unique" | "repeatable" | CultistRecipeCategory
  >("all");
  const [recipeSearch, setRecipeSearch] = useState("");
  const [recipeSort, setRecipeSort] = useState<
    "default" | "profitDesc" | "costAsc" | "durationAsc"
  >("default");
  const [onlyUnusedRecipes, setOnlyUnusedRecipes] = useState(false);
  const cultistSimRef = useRef<HTMLDivElement | null>(null);

  const usedCultistRecipeSet = useMemo(
    () => new Set(usedCultistRecipeIds ?? []),
    [usedCultistRecipeIds],
  );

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

  const evaluatedFlips = useMemo(() => {
    if (!snapshot) return [];
    return evaluateTraderFlips({
      snapshot,
      hasIntelCenterLv3,
      maxTraderLevel,
      basis,
      conservativeSellPrice,
      completedQuestIds: completedQuestSet,
      onlyUnlocked: onlyUnlockedFlips,
    });
  }, [
    snapshot,
    hasIntelCenterLv3,
    maxTraderLevel,
    basis,
    conservativeSellPrice,
    completedQuestSet,
    onlyUnlockedFlips,
  ]);

  const profitableFlipsCount = useMemo(
    () => evaluatedFlips.filter((f) => f.unitProfit > 0).length,
    [evaluatedFlips],
  );

  const flipTraderOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of evaluatedFlips) {
      map.set(f.traderId, tradersById[f.traderId]?.nameKo ?? f.traderId.slice(-6));
    }
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1], "ko"));
  }, [evaluatedFlips, tradersById]);

  const filteredFlips = useMemo(() => {
    const q = query.trim();
    const list = evaluatedFlips.filter((f) => {
      if (flipTraderFilter !== "all" && f.traderId !== flipTraderFilter) return false;
      if (onlyProfitableFlips && f.unitProfit <= 0) return false;
      if (excludeSpikeTraps && f.activity.isPriceSpikeWarning) return false;
      if (excludeGunsAndPresets && f.isGunOrPreset) return false;
      if (flipMinOffers > 0 && f.activity.offerCount < flipMinOffers) return false;
      if (q) {
        const fields = [
          f.item.nameKo,
          f.item.nameEn,
          f.item.shortNameKo,
          f.item.shortNameEn,
          tradersById[f.traderId]?.nameKo,
        ];
        if (!matchesKoreanQuery(q, fields)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      switch (flipSort) {
        case "unitProfit":
          return b.unitProfit - a.unitProfit || b.activity.offerCount - a.activity.offerCount;
        case "restockProfit": {
          const av = a.restockTotalProfit ?? a.unitProfit;
          const bv = b.restockTotalProfit ?? b.unitProfit;
          return bv - av || b.activity.offerCount - a.activity.offerCount;
        }
        case "roi":
          return b.roiPercent - a.roiPercent || b.unitProfit - a.unitProfit;
        case "offersDesc":
          return b.activity.offerCount - a.activity.offerCount || b.unitProfit - a.unitProfit;
        default:
          return b.compositeRankScore - a.compositeRankScore || b.unitProfit - a.unitProfit;
      }
    });
  }, [
    evaluatedFlips,
    flipTraderFilter,
    onlyProfitableFlips,
    excludeSpikeTraps,
    excludeGunsAndPresets,
    flipMinOffers,
    query,
    flipSort,
    tradersById,
  ]);

  const handleToggleFlipHistory = (itemId: string) => {
    if (expandedHistoryItemId === itemId) {
      setExpandedHistoryItemId(null);
      return;
    }
    setExpandedHistoryItemId(itemId);
    const cacheKey = `${marketMode}:${itemId}`;
    const existing = historyCache[cacheKey];
    if (existing && (existing.loading || existing.points.length > 0)) return;
    setHistoryCache((prev) => ({
      ...prev,
      [cacheKey]: { loading: true, error: null, points: [] },
    }));
    void fetchItemPriceHistory(marketMode, itemId)
      .then((points) => {
        setHistoryCache((prev) => ({
          ...prev,
          [cacheKey]: { loading: false, error: null, points },
        }));
      })
      .catch((err) => {
        setHistoryCache((prev) => ({
          ...prev,
          [cacheKey]: {
            loading: false,
            error: err instanceof Error ? err.message : "시세 이력 조회 실패",
            points: [],
          },
        }));
      });
  };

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
      if (prioritizeActiveCrafts) {
        const tierDiff = activityTierRank(b.activity.tier) - activityTierRank(a.activity.tier);
        if (tierDiff !== 0) return tierDiff;
      }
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
  }, [
    evaluatedCrafts,
    stationFilter,
    onlyCraftable,
    onlyNeededCrafts,
    prioritizeActiveCrafts,
    query,
    craftSort,
  ]);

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
      if (prioritizeActiveBarters) {
        const tierDiff = activityTierRank(b.activity.tier) - activityTierRank(a.activity.tier);
        if (tierDiff !== 0) return tierDiff;
      }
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
    prioritizeActiveBarters,
    query,
    barterSort,
    tradersById,
  ]);

  const cultistTier = useMemo(() => {
    const totalBase = cultistSlots.reduce((sum, it) => sum + (it.basePrice || 0), 0);
    return evaluateCultistTier(totalBase, useSacredAmulet);
  }, [cultistSlots, useSacredAmulet]);

  const matchedFixedRecipe = useMemo(
    () => matchFixedCultistRecipe(cultistSlots.map((s) => s.id)),
    [cultistSlots],
  );

  const evaluatedFixedRecipes = useMemo(() => {
    if (!snapshot) return [];
    return evaluateFixedCultistRecipes({
      snapshot,
      hasIntelCenterLv3,
      maxTraderLevel,
      includeFlea,
      basis,
      usedRecipeIds: usedCultistRecipeSet,
    });
  }, [
    snapshot,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
    usedCultistRecipeSet,
  ]);

  const cultistRecipeCounts = useMemo(() => {
    const uniqueTotal = CULTIST_FIXED_RECIPES.filter((r) => !r.repeatable).length;
    const repeatTotal = CULTIST_FIXED_RECIPES.filter((r) => r.repeatable).length;
    const uniqueUsed = evaluatedFixedRecipes.filter((r) => !r.recipe.repeatable && r.isUsed).length;
    return { uniqueTotal, repeatTotal, uniqueUsed };
  }, [evaluatedFixedRecipes]);

  const filteredFixedRecipes = useMemo(() => {
    const q = recipeSearch.trim();
    const list = evaluatedFixedRecipes.filter((r) => {
      if (recipeCategoryFilter === "unique" && r.recipe.repeatable) return false;
      if (recipeCategoryFilter === "repeatable" && !r.recipe.repeatable) return false;
      if (
        recipeCategoryFilter !== "all" &&
        recipeCategoryFilter !== "unique" &&
        recipeCategoryFilter !== "repeatable" &&
        r.recipe.category !== recipeCategoryFilter
      ) {
        return false;
      }
      if (onlyUnusedRecipes && r.isUsed) return false;
      if (q) {
        const fields = [
          r.recipe.specialOutputTextKo,
          CULTIST_RECIPE_CATEGORY_LABELS[r.recipe.category],
          ...r.inputs.flatMap((i) => [
            i.nameKo,
            i.ref.fallbackNameKo,
            i.item?.nameKo,
            i.item?.nameEn,
            i.item?.shortNameEn,
          ]),
          ...r.outputs.flatMap((o) => [
            o.nameKo,
            o.ref.fallbackNameKo,
            o.item?.nameKo,
            o.item?.nameEn,
            o.item?.shortNameEn,
          ]),
        ];
        if (!matchesKoreanQuery(q, fields)) return false;
      }
      return true;
    });
    if (recipeSort === "default") return list;
    return [...list].sort((a, b) => {
      if (recipeSort === "durationAsc") {
        return a.recipe.durationSec - b.recipe.durationSec;
      }
      if (recipeSort === "costAsc") {
        if (a.inputMissingPrice !== b.inputMissingPrice) return a.inputMissingPrice ? 1 : -1;
        return a.inputCost - b.inputCost;
      }
      // profitDesc
      const av = a.netProfit;
      const bv = b.netProfit;
      if ((av === null) !== (bv === null)) return av === null ? 1 : -1;
      return (bv ?? 0) - (av ?? 0);
    });
  }, [evaluatedFixedRecipes, recipeCategoryFilter, onlyUnusedRecipes, recipeSearch, recipeSort]);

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
      useSacredAmulet,
      limit: 6,
    });
  }, [snapshot, cultistTarget, maxTraderLevel, includeFlea, basis, useSacredAmulet]);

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
              <h1 style={{ margin: 0, fontSize: 19 }}>경제 엔진 · 제작 · 바터 · 상인→플리 · 컬티스트</h1>
              <div className="filter-pill-group">
                <button
                  type="button"
                  className={`toggle-pill ${marketMode === "regular" ? "active" : ""}`}
                  onClick={() => {
                    setExpandedHistoryItemId(null);
                    onChangeMarketMode("regular");
                  }}
                >
                  PVP
                </button>
                <button
                  type="button"
                  className={`toggle-pill ${marketMode === "pve" ? "active" : ""}`}
                  onClick={() => {
                    setExpandedHistoryItemId(null);
                    onChangeMarketMode("pve");
                  }}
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
            aria-selected={subTab === "flips"}
            className={`economy-subtab ${subTab === "flips" ? "active" : ""}`}
            onClick={() => setSubTab("flips")}
          >
            <TrendingUp size={14} />
            <span>상인→플리 차익 ({profitableFlipsCount})</span>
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

        {(!snapshot || ((subTab === "crafts" || subTab === "barters") && !catalog)) && loading ? (
          <div className="economy-empty">
            <div className="spinner" />
            <div>실시간 제작·바터·플리 시세를 불러오는 중...</div>
          </div>
        ) : !snapshot || ((subTab === "crafts" || subTab === "barters") && !catalog) ? (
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

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={prioritizeActiveCrafts}
                  onChange={(e) => setPrioritizeActiveCrafts(e.target.checked)}
                />
                <span>거래 활발 우선</span>
              </label>
            </div>

            <div className="economy-list">
              {filteredCrafts.slice(0, 80).map((c) => (
                <div key={c.id} className={`economy-row-card ${c.netProfit > 0 && !c.missingPrice ? "is-positive" : ""}`}>
                  <div className="economy-row-top">
                    <div
                      className="economy-item-head clickable"
                      title="클릭하여 아이템 상세 및 큰 이미지 보기"
                      onClick={() => onOpenItemDetail?.(c.productId)}
                    >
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
                          {(c.sellTarget === "flea" || (c.productItem && !c.productItem.isNoFlea)) && (
                            <span
                              className={`activity-pill ${c.activity.tier}`}
                              title={formatActivityTooltip(c.activity)}
                            >
                              {c.activity.labelKo} · 매물 {c.activity.offerCount}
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
                      <span
                        key={`${c.id}-m-${m.itemId}-${idx}`}
                        className="economy-req-chip clickable"
                        title="클릭하여 재료 상세 보기"
                        onClick={() => onOpenItemDetail?.(m.itemId)}
                      >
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
                      <span
                        key={`${c.id}-t-${t.itemId}-${idx}`}
                        className="economy-req-chip is-tool clickable"
                        title="클릭하여 도구 상세 보기"
                        onClick={() => onOpenItemDetail?.(t.itemId)}
                      >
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

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={prioritizeActiveBarters}
                  onChange={(e) => setPrioritizeActiveBarters(e.target.checked)}
                />
                <span>거래 활발 우선</span>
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
                      <div
                        className="economy-item-head clickable"
                        title="클릭하여 아이템 상세 및 큰 이미지 보기"
                        onClick={() => onOpenItemDetail?.(b.offeredId)}
                      >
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
                            {(b.bestSellTarget === "flea" || (b.offeredItem && !b.offeredItem.isNoFlea)) && (
                              <span
                                className={`activity-pill ${b.activity.tier}`}
                                title={formatActivityTooltip(b.activity)}
                              >
                                {b.activity.labelKo} · 매물 {b.activity.offerCount}
                              </span>
                            )}
                            {unlockTask && (
                              <button
                                type="button"
                                className="economy-badge task-link"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenQuestDetail(unlockTask.id);
                                }}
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
                        <span
                          key={`${b.id}-m-${m.itemId}-${idx}`}
                          className="economy-req-chip clickable"
                          title="클릭하여 재료 상세 보기"
                          onClick={() => onOpenItemDetail?.(m.itemId)}
                        >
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
        ) : subTab === "flips" ? (
          <>
            <div className="flip-summary-note">
              <Activity size={14} style={{ flexShrink: 0 }} />
              <span>
                <strong>EFT 정확한 플리 수수료 공식</strong> (기준가 basePrice 기반
                {hasIntelCenterLv3 ? ", 정보센터 Lv3 -30% 할인 적용 중" : ", 정보센터 Lv3 미보유"})으로 순차익을 계산합니다.
                EFT API는 실제 체결량을 제공하지 않으므로{" "}
                <strong>실시간 매물 수(lastOfferCount)·스캔 최신성·24h 시세 연속성·급등/허매물 감지</strong>로 거래 활발도를 산출합니다.
              </span>
            </div>

            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 220px", maxWidth: 300 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="아이템 또는 상인 검색..."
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
                aria-label="구매 상인 필터"
                value={flipTraderFilter}
                onChange={(e) => setFlipTraderFilter(e.target.value)}
              >
                <option value="all">전체 상인</option>
                {flipTraderOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                className="economy-select"
                aria-label="차익 정렬"
                value={flipSort}
                onChange={(e) => setFlipSort(e.target.value as FlipSort)}
              >
                <option value="activeProfit">활발도×수익 추천순</option>
                <option value="unitProfit">개당 순차익순</option>
                <option value="restockProfit">리셋당 총 순차익순</option>
                <option value="roi">수익률(ROI)순</option>
                <option value="offersDesc">거래 활발순 (매물 많은순)</option>
              </select>

              <select
                className="economy-select"
                aria-label="최소 매물 수 필터"
                value={flipMinOffers}
                onChange={(e) => setFlipMinOffers(Number(e.target.value))}
              >
                <option value={0}>전체 매물</option>
                <option value={5}>매물 5개+</option>
                <option value={10}>매물 10개+ (활발)</option>
                <option value={20}>매물 20개+ (매우 활발)</option>
              </select>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyProfitableFlips}
                  onChange={(e) => setOnlyProfitableFlips(e.target.checked)}
                />
                <span>이득 품목만</span>
              </label>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={excludeSpikeTraps}
                  onChange={(e) => setExcludeSpikeTraps(e.target.checked)}
                />
                <span>급등·허매물 제외</span>
              </label>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={excludeGunsAndPresets}
                  onChange={(e) => setExcludeGunsAndPresets(e.target.checked)}
                />
                <span>총기/프리셋 제외</span>
              </label>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={conservativeSellPrice}
                  onChange={(e) => setConservativeSellPrice(e.target.checked)}
                />
                <span>보수적 판매가(최저·평균 중 낮은가)</span>
              </label>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyUnlockedFlips}
                  onChange={(e) => setOnlyUnlockedFlips(e.target.checked)}
                />
                <span>해금 품목만</span>
              </label>

              <span style={{ fontSize: 11.5, color: "var(--text-2)", marginLeft: "auto" }}>
                표시 {Math.min(100, filteredFlips.length)} / {filteredFlips.length}건
              </span>
            </div>

            <div className="economy-list">
              {filteredFlips.slice(0, 100).map((f, idx) => {
                const traderName = tradersById[f.traderId]?.nameKo ?? f.traderId.slice(-6);
                const unlockTask = f.taskUnlockId ? tasksById[f.taskUnlockId] : null;
                const isExpanded = expandedHistoryItemId === f.item.id;
                const historyState = historyCache[`${marketMode}:${f.item.id}`];

                return (
                  <div
                    key={f.id}
                    className={`economy-row-card ${f.unitProfit > 0 ? "is-positive" : ""}`}
                  >
                    <div className="economy-row-top">
                      <div
                        className="economy-item-head clickable"
                        title="클릭하여 아이템 상세 및 큰 이미지 보기"
                        onClick={() => onOpenItemDetail?.(f.item.id)}
                      >
                        <span className={`bis-rank flip-rank-badge rank-${idx < 3 ? idx + 1 : "n"}`}>
                          #{idx + 1}
                        </span>
                        <img
                          src={f.item.iconLink}
                          alt=""
                          className="economy-item-icon"
                          loading="lazy"
                        />
                        <div>
                          <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <strong style={{ fontSize: 13.5 }}>{f.item.nameKo}</strong>
                            <span style={{ fontSize: 11, color: "var(--text-2)" }}>
                              {f.item.shortNameEn}
                            </span>
                            <span
                              className={`activity-pill ${f.activity.tier}`}
                              title={formatActivityTooltip(f.activity)}
                            >
                              {f.activity.labelKo} · 매물 {f.activity.offerCount}
                            </span>
                            {f.activity.isPriceSpikeWarning && (
                              <span className="economy-badge warn">급등·허매물 주의</span>
                            )}
                            {f.isGunOrPreset && (
                              <span className="economy-badge warn">총기 리시버 주의</span>
                            )}
                            {f.taskUnlockId && (
                              unlockTask ? (
                                <button
                                  type="button"
                                  className="economy-badge task-link"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onOpenQuestDetail(unlockTask.id);
                                  }}
                                >
                                  {f.isUnlocked ? `해금됨: ${unlockTask.nameKo}` : `퀘스트 필요: ${unlockTask.nameKo}`}
                                </button>
                              ) : (
                                <span className="economy-badge muted">
                                  {f.isUnlocked ? "해금됨" : "퀘스트 해금 필요"}
                                </span>
                              )
                            )}
                          </div>
                          <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 2 }}>
                            {traderName} LL{f.minTraderLevel}
                            {f.buyCurrency !== "RUB"
                              ? ` (${f.buyPriceOriginal.toLocaleString("en-US")} ${f.buyCurrency})`
                              : ""}
                            {f.buyLimit ? ` · 리셋당 최대 ${f.buyLimit}개` : ""}
                            {` · 슬롯당 ${f.profitPerSlot >= 0 ? "+" : ""}${formatRub(f.profitPerSlot)}`}
                          </div>
                        </div>
                      </div>

                      <div className="economy-metrics flip-metrics">
                        <div className="economy-metric" data-metric="buy">
                          <span className="metric-k">상인 구매가</span>
                          <span className="metric-v">{formatRub(f.buyPriceRUB)}</span>
                          {f.buyCurrency !== "RUB" && (
                            <span className="metric-sub">
                              {f.buyPriceOriginal.toLocaleString("en-US")} {f.buyCurrency}
                            </span>
                          )}
                        </div>
                        <div className="economy-metric" data-metric="sell">
                          <span className="metric-k">플리 판매가</span>
                          <span className="metric-v">{formatRub(f.sellPriceGross)}</span>
                        </div>
                        <div className="economy-metric" data-metric="fee">
                          <span className="metric-k">플리 수수료</span>
                          <span className="metric-v neg">-{formatRub(f.fleaFee)}</span>
                          <span className="metric-sub">{f.feeRatePercent.toFixed(1)}%</span>
                        </div>
                        <div className="economy-metric" data-metric="unitProfit">
                          <span className="metric-k">개당 순차익</span>
                          <span className={`metric-v ${f.unitProfit >= 0 ? "pos" : "neg"}`}>
                            {`${f.unitProfit >= 0 ? "+" : ""}${formatRub(f.unitProfit)}`}
                          </span>
                          <span className="metric-sub">ROI {f.roiPercent.toFixed(1)}%</span>
                        </div>
                        <div className="economy-metric" data-metric="restockProfit">
                          <span className="metric-k">리셋당 총 차익</span>
                          <span
                            className={`metric-v ${
                              f.restockTotalProfit !== null && f.restockTotalProfit >= 0
                                ? "pos"
                                : f.restockTotalProfit !== null
                                  ? "neg"
                                  : ""
                            }`}
                          >
                            {f.restockTotalProfit !== null
                              ? `${f.restockTotalProfit >= 0 ? "+" : ""}${formatRub(f.restockTotalProfit)}`
                              : "-"}
                          </span>
                        </div>
                        <button
                          type="button"
                          className={`hud-pill-btn ${isExpanded ? "accent" : ""}`}
                          onClick={() => handleToggleFlipHistory(f.item.id)}
                        >
                          <Activity size={13} />
                          <span>시세 추이</span>
                          {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                        </button>
                      </div>
                    </div>

                    {isExpanded && <FlipHistoryDrawer state={historyState} />}
                  </div>
                );
              })}
              {filteredFlips.length === 0 && (
                <div className="economy-empty">조건에 맞는 상인→플리 차익 품목이 없습니다.</div>
              )}
            </div>
          </>
        ) : (
          <>
          <div className="cultist-grid" ref={cultistSimRef}>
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
                    <div
                      key={`${slot.id}-${idx}`}
                      className="cultist-slot filled clickable"
                      title="클릭하여 아이템 상세 및 큰 이미지 보기"
                      onClick={() => onOpenItemDetail?.(slot.id)}
                    >
                      <img src={slot.iconLink} alt="" className="cultist-slot-icon" />
                      <div className="cultist-slot-name" title={slot.nameKo}>
                        {slot.shortNameKo || slot.nameKo}
                      </div>
                      <div className="cultist-slot-base">{formatRub(slot.basePrice)}</div>
                      <button
                        type="button"
                        className="cultist-slot-remove"
                        aria-label="슬롯 제거"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCultistSlots((prev) => prev.filter((_, i) => i !== idx));
                        }}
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

              {matchedFixedRecipe && (
                <div
                  className={`cultist-fixed-match-banner ${
                    !matchedFixedRecipe.repeatable && usedCultistRecipeSet.has(matchedFixedRecipe.id)
                      ? "is-used-warn"
                      : ""
                  }`}
                >
                  <div className="cultist-fixed-match-head">
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                      {!matchedFixedRecipe.repeatable && usedCultistRecipeSet.has(matchedFixedRecipe.id) ? (
                        <AlertTriangle size={14} />
                      ) : (
                        <Sparkles size={14} />
                      )}
                      <strong>고정 레시피 발동 감지!</strong>
                      <span
                        className={`economy-badge ${matchedFixedRecipe.repeatable ? "fir" : "muted"}`}
                      >
                        {matchedFixedRecipe.repeatable ? "무한 반복" : "1회성"}
                      </span>
                      <span className="economy-badge">
                        소요 {matchedFixedRecipe.durationLabelKo}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={() =>
                        onStartTimer({
                          kind: "cultist",
                          label: `컬티스트 고정 (${matchedFixedRecipe.durationLabelKo})`,
                          stationNameKo: "컬티스트 서클",
                          durationSec: matchedFixedRecipe.durationSec,
                        })
                      }
                    >
                      <Timer size={12} />
                      <span>{matchedFixedRecipe.durationLabelKo} 타이머 시작</span>
                    </button>
                  </div>
                  {!matchedFixedRecipe.repeatable && usedCultistRecipeSet.has(matchedFixedRecipe.id) && (
                    <div className="cultist-fixed-match-warn">
                      이 프로필에서 이미 사용 완료 체크됨 — 재투입 시 일반 기준가 보상으로 처리됩니다.
                    </div>
                  )}
                  <div className="cultist-fixed-match-out">
                    확정 보상:{" "}
                    <strong>
                      {matchedFixedRecipe.outputMode === "special"
                        ? matchedFixedRecipe.specialOutputTextKo
                        : matchedFixedRecipe.outputs
                            .map((o) => {
                              const resolvedName =
                                snapshot?.itemsById[o.itemId]?.shortNameKo ||
                                snapshot?.itemsById[o.itemId]?.nameKo ||
                                o.fallbackNameKo;
                              const qty = o.count > 1 ? ` ×${o.count}` : "";
                              const note = o.noteKo ? ` (${o.noteKo})` : "";
                              return `${resolvedName}${qty}${note}`;
                            })
                            .join(
                              matchedFixedRecipe.outputMode === "oneOf"
                                ? " 또는 "
                                : matchedFixedRecipe.outputMode === "pool"
                                  ? " / "
                                  : " + ",
                            )}
                      {matchedFixedRecipe.outputMode === "pool" && matchedFixedRecipe.outputPoolTotalCount
                        ? ` (총 ${matchedFixedRecipe.outputPoolTotalCount}개)`
                        : ""}
                    </strong>
                  </div>
                </div>
              )}

              <div className="cultist-meter-box">
                <div className="cultist-amulet-row">
                  <label className="economy-inline-check">
                    <input
                      type="checkbox"
                      checked={useSacredAmulet}
                      onChange={(e) => setUseSacredAmulet(e.target.checked)}
                    />
                    <span>성스러운 부적 (+15%)</span>
                  </label>
                  {useSacredAmulet && cultistTier.rawBasePrice > 0 && (
                    <span className="cultist-amulet-breakdown">
                      원가 {formatRub(cultistTier.rawBasePrice)} + 부적{" "}
                      {formatRub(cultistTier.amuletBonusValue)} ={" "}
                      <strong>{formatRub(cultistTier.totalBasePrice)}</strong>
                    </span>
                  )}
                </div>

                <div className="cultist-meter-nums">
                  <div>
                    <span className="metric-k">
                      {useSacredAmulet ? "유효 기준가 (부적 +15% 포함)" : "총 기준가 (Base Price)"}
                    </span>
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
                    {useSacredAmulet ? " · 성스러운 부적 +15% 적용" : ""}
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
                          <span
                            key={s.item.id}
                            className="economy-req-chip clickable"
                            title="클릭하여 아이템 상세 보기"
                            onClick={() => onOpenItemDetail?.(s.item.id)}
                          >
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

          {/* Fixed Recipes Catalog (66 verified EFT Wiki recipes) */}
          <section className="cultist-recipes-section">
            <div className="cultist-recipes-header">
              <div>
                <h2 style={{ margin: 0, fontSize: 16, display: "flex", alignItems: "center", gap: 8 }}>
                  <span>고정 레시피 도감 ({CULTIST_FIXED_RECIPES.length}종)</span>
                  <span className="economy-badge fir">
                    1회성 완료 {cultistRecipeCounts.uniqueUsed} / {cultistRecipeCounts.uniqueTotal}
                  </span>
                </h2>
                <div style={{ fontSize: 11.5, color: "var(--text-1)", marginTop: 3 }}>
                  1회성 고정 레시피 완료 상태는 {marketMode === "pve" ? "PVE" : "PVP"} 프로필별로 저장됩니다 · 재투입 시 일반 기준가 보상으로 처리됩니다
                </div>
              </div>
            </div>

            <div className="arsenal-caliber-bar">
              {(
                [
                  ["all", `전체 (${CULTIST_FIXED_RECIPES.length})`],
                  ["unique", `1회성 (${cultistRecipeCounts.uniqueTotal})`],
                  ["repeatable", `반복 가능 (${cultistRecipeCounts.repeatTotal})`],
                  ["quest_value", CULTIST_RECIPE_CATEGORY_LABELS.quest_value],
                  ["figurine", CULTIST_RECIPE_CATEGORY_LABELS.figurine],
                  ["utility", CULTIST_RECIPE_CATEGORY_LABELS.utility],
                  ["container", CULTIST_RECIPE_CATEGORY_LABELS.container],
                  ["seasonal", CULTIST_RECIPE_CATEGORY_LABELS.seasonal],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`toggle-pill ${recipeCategoryFilter === key ? "active" : ""}`}
                  onClick={() => setRecipeCategoryFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 220px", maxWidth: 320 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="투입 또는 보상 아이템 검색..."
                  value={recipeSearch}
                  onChange={(e) => setRecipeSearch(e.target.value)}
                />
                {recipeSearch && (
                  <button type="button" className="search-clear-btn" onClick={() => setRecipeSearch("")}>
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                className="economy-select"
                aria-label="고정 레시피 정렬"
                value={recipeSort}
                onChange={(e) =>
                  setRecipeSort(
                    e.target.value as "default" | "profitDesc" | "costAsc" | "durationAsc",
                  )
                }
              >
                <option value="default">기본순</option>
                <option value="profitDesc">예상 차익 높은순</option>
                <option value="costAsc">투입 비용 낮은순</option>
                <option value="durationAsc">소요 시간 짧은순</option>
              </select>

              <label className="economy-inline-check">
                <input
                  type="checkbox"
                  checked={onlyUnusedRecipes}
                  onChange={(e) => setOnlyUnusedRecipes(e.target.checked)}
                />
                <span>미사용 1회성만</span>
              </label>

              <span style={{ fontSize: 11.5, color: "var(--text-2)", marginLeft: "auto" }}>
                표시 {filteredFixedRecipes.length}종
              </span>
            </div>

            <div className="cultist-recipe-list">
              {filteredFixedRecipes.map((r) => (
                <div
                  key={r.recipe.id}
                  className={`cultist-recipe-row ${r.isUsed ? "is-used" : ""}`}
                >
                  <div className="cultist-recipe-status">
                    {r.recipe.repeatable ? (
                      <span className="cultist-repeat-badge">반복</span>
                    ) : (
                      <button
                        type="button"
                        className={`cultist-recipe-check ${r.isUsed ? "checked" : ""}`}
                        aria-label={`${r.inputs[0]?.nameKo ?? r.recipe.id} 1회성 완료 체크`}
                        aria-pressed={r.isUsed}
                        title={r.isUsed ? "사용 완료 해제" : "사용 완료로 표시"}
                        onClick={() => onToggleCultistRecipeUsed?.(r.recipe.id)}
                      >
                        {r.isUsed && <Check size={12} />}
                      </button>
                    )}
                  </div>

                  <div className="cultist-recipe-flow">
                    <div className="cultist-recipe-chips">
                      {r.inputs.map((inp, idx) => (
                        <span
                          key={`${r.recipe.id}-in-${idx}`}
                          className="economy-req-chip clickable"
                          title="클릭하여 아이템 상세 보기"
                          onClick={() => onOpenItemDetail?.(inp.ref.itemId)}
                        >
                          {inp.item?.iconLink && <img src={inp.item.iconLink} alt="" loading="lazy" />}
                          <span>
                            {inp.nameKo}
                            {inp.ref.count > 1 ? ` ×${inp.ref.count}` : ""}
                          </span>
                        </span>
                      ))}
                    </div>

                    <div className="cultist-recipe-arrow">
                      <ArrowRight size={13} />
                      <span>{r.recipe.durationLabelKo}</span>
                    </div>

                    <div className="cultist-recipe-chips">
                      {r.recipe.outputMode === "special" ? (
                        <span className="economy-req-chip is-tool">
                          <span>{r.recipe.specialOutputTextKo}</span>
                        </span>
                      ) : (
                        <>
                          {r.outputs.map((out, idx) => (
                            <span
                              key={`${r.recipe.id}-out-${idx}`}
                              className="economy-req-chip clickable"
                              title="클릭하여 아이템 상세 보기"
                              onClick={() => onOpenItemDetail?.(out.ref.itemId)}
                            >
                              {out.item?.iconLink && <img src={out.item.iconLink} alt="" loading="lazy" />}
                              <span>
                                {out.nameKo}
                                {out.ref.count > 1 ? ` ×${out.ref.count}` : ""}
                                {out.ref.noteKo ? ` (${out.ref.noteKo})` : ""}
                              </span>
                            </span>
                          ))}
                          {r.recipe.outputMode === "oneOf" && (
                            <span className="economy-badge muted">택1</span>
                          )}
                          {r.recipe.outputMode === "pool" && r.recipe.outputPoolTotalCount && (
                            <span className="economy-badge muted">
                              랜덤 {r.recipe.outputPoolTotalCount}개
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className="cultist-recipe-metrics">
                    <div className="economy-metric">
                      <span className="metric-k">투입가</span>
                      <span className="metric-v">
                        {r.inputMissingPrice ? "비거래" : formatRub(r.inputCost)}
                      </span>
                    </div>
                    <div className="economy-metric">
                      <span className="metric-k">보상가</span>
                      <span className="metric-v">
                        {r.recipe.outputMode === "special"
                          ? "특수 보상"
                          : r.outputMissingPrice || r.outputValue === null
                            ? "비거래"
                            : `${r.isEstimatedOutput ? "~" : ""}${formatRub(r.outputValue)}`}
                      </span>
                    </div>
                    <div className="economy-metric">
                      <span className="metric-k">예상 차익</span>
                      <span
                        className={`metric-v ${
                          r.netProfit === null ? "" : r.netProfit >= 0 ? "pos" : "neg"
                        }`}
                      >
                        {r.netProfit === null
                          ? "-"
                          : `${r.isEstimatedOutput ? "~" : ""}${r.netProfit >= 0 ? "+" : ""}${formatRub(r.netProfit)}`}
                      </span>
                    </div>
                  </div>

                  <div className="cultist-recipe-actions">
                    <button
                      type="button"
                      className="hud-pill-btn"
                      onClick={() => {
                        const expanded: FleaMarketItem[] = [];
                        for (const inp of r.recipe.inputs) {
                          const found = snapshot.itemsById[inp.itemId];
                          if (!found) continue;
                          for (let k = 0; k < inp.count; k++) expanded.push(found);
                        }
                        if (expanded.length > 0) {
                          setCultistSlots(expanded.slice(0, 5));
                          cultistSimRef.current?.scrollIntoView({
                            behavior: "smooth",
                            block: "nearest",
                          });
                        }
                      }}
                    >
                      슬롯 채우기
                    </button>
                    <button
                      type="button"
                      className="hud-pill-btn"
                      title={`${r.recipe.durationLabelKo} 타이머 시작`}
                      onClick={() =>
                        onStartTimer({
                          kind: "cultist",
                          label: `컬티스트 (${r.inputs[0]?.nameKo ?? "고정"})`,
                          stationNameKo: "컬티스트 서클",
                          durationSec: r.recipe.durationSec,
                        })
                      }
                    >
                      <Timer size={12} />
                      <span>타이머</span>
                    </button>
                  </div>
                </div>
              ))}
              {filteredFixedRecipes.length === 0 && (
                <div className="economy-empty">조건에 맞는 고정 레시피가 없습니다.</div>
              )}
            </div>
          </section>
          </>
        )}
      </div>
    </main>
  );
}
