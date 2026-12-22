import type {
  FleaMarketItem,
  FleaMarketSnapshot,
  HideoutStationSpec,
  MarketGameMode,
} from "../types/tarkov";
import type { AggregatedNeededItem } from "./neededItems";
import { calculateFleaFee } from "./fleaMarket";

export interface RawRecipeItem {
  item: string;
  count: number;
  attributes?: {
    tool?: boolean;
    [key: string]: unknown;
  };
}

export interface RawCraftRecipe {
  id: string;
  station: string;
  level: number;
  duration: number;
  requiredItems: RawRecipeItem[];
  productItem: RawRecipeItem;
  gameEditions?: string[];
}

export interface RawBarterRecipe {
  id: string;
  trader: string;
  minTraderLevel: number;
  buyLimit?: number | null;
  restockAmount?: number | null;
  taskUnlock?: string | null;
  requiredItems: RawRecipeItem[];
  offeredItem: RawRecipeItem;
}

export interface EconomyCatalog {
  mode: MarketGameMode;
  crafts: RawCraftRecipe[];
  barters: RawBarterRecipe[];
  fetchedAtMs: number;
}

const CATALOG_CACHE_TTL_MS = 5 * 60 * 1000;

const catalogCache: Record<MarketGameMode, EconomyCatalog | null> = {
  regular: null,
  pve: null,
};

export function getCachedEconomyCatalog(mode: MarketGameMode): EconomyCatalog | null {
  return catalogCache[mode];
}

export async function fetchEconomyCatalog(
  mode: MarketGameMode,
  options?: { force?: boolean },
): Promise<EconomyCatalog> {
  const existing = catalogCache[mode];
  if (!options?.force && existing && Date.now() - existing.fetchedAtMs < CATALOG_CACHE_TTL_MS) {
    return existing;
  }

  const base = mode === "pve" ? "https://json.tarkov.dev/pve" : "https://json.tarkov.dev/regular";
  const [craftsRes, bartersRes] = await Promise.all([
    fetch(`${base}/crafts`, { cache: "no-cache" }),
    fetch(`${base}/barters`, { cache: "no-cache" }),
  ]);

  if (!craftsRes.ok) {
    throw new Error(`제작 레시피 조회 실패 (${mode}: HTTP ${craftsRes.status})`);
  }
  if (!bartersRes.ok) {
    throw new Error(`바터 목록 조회 실패 (${mode}: HTTP ${bartersRes.status})`);
  }

  const craftsJson = (await craftsRes.json()) as { data?: RawCraftRecipe[] };
  const bartersJson = (await bartersRes.json()) as { data?: RawBarterRecipe[] };

  const catalog: EconomyCatalog = {
    mode,
    crafts: Array.isArray(craftsJson.data) ? craftsJson.data : [],
    barters: Array.isArray(bartersJson.data) ? bartersJson.data : [],
    fetchedAtMs: Date.now(),
  };

  catalogCache[mode] = catalog;
  return catalog;
}

export type BuySourceKind = "trader" | "flea" | "none";

export interface BestBuyOption {
  priceRUB: number;
  source: BuySourceKind;
  traderId?: string;
  minTraderLevel?: number;
  taskUnlock?: string | null;
}

export function getBestBuyOption(
  item: FleaMarketItem | undefined,
  options: {
    maxTraderLevel: number;
    includeFlea: boolean;
    basis: "lastLow" | "avg24h";
  },
): BestBuyOption {
  if (!item) return { priceRUB: 0, source: "none" };

  let bestTrader: BestBuyOption | null = null;
  for (const offer of item.buyFromTrader) {
    if (offer.minTraderLevel > options.maxTraderLevel) continue;
    if (offer.priceRUB <= 0) continue;
    if (!bestTrader || offer.priceRUB < bestTrader.priceRUB) {
      bestTrader = {
        priceRUB: offer.priceRUB,
        source: "trader",
        traderId: offer.traderId,
        minTraderLevel: offer.minTraderLevel,
        taskUnlock: offer.taskUnlock,
      };
    }
  }

  let bestFlea: BestBuyOption | null = null;
  if (options.includeFlea && !item.isNoFlea) {
    const fleaPrice =
      options.basis === "avg24h"
        ? item.avg24hPrice || item.lastLowPrice || 0
        : item.lastLowPrice || item.avg24hPrice || 0;
    if (fleaPrice > 0) {
      bestFlea = {
        priceRUB: fleaPrice,
        source: "flea",
      };
    }
  }

  if (bestTrader && bestFlea) {
    return bestTrader.priceRUB <= bestFlea.priceRUB ? bestTrader : bestFlea;
  }
  return bestTrader ?? bestFlea ?? { priceRUB: 0, source: "none" };
}

export type MarketActivityTier = "hot" | "active" | "normal" | "thin";

export interface MarketActivityInfo {
  score: number;
  tier: MarketActivityTier;
  labelKo: string;
  offerCount: number;
  scanAgeMin: number | null;
  spikeRatio: number;
  isPriceSpikeWarning: boolean;
  has24hRange: boolean;
}

export function activityTierRank(tier: MarketActivityTier): number {
  switch (tier) {
    case "hot":
      return 3;
    case "active":
      return 2;
    case "normal":
      return 1;
    default:
      return 0;
  }
}

export function evaluateMarketActivity(
  item: FleaMarketItem | null | undefined,
  nowMs = Date.now(),
): MarketActivityInfo {
  const offerCount = Math.max(0, item?.lastOfferCount ?? 0);
  const offerPts = offerCount > 0 ? Math.min(60, Math.round(Math.log2(offerCount + 1) * 11)) : 0;

  const scanMs = item?.lastScan ? Date.parse(item.lastScan) : NaN;
  const scanAgeMin = Number.isFinite(scanMs)
    ? Math.max(0, Math.round((nowMs - scanMs) / 60000))
    : null;
  const recencyPts =
    scanAgeMin === null
      ? 0
      : scanAgeMin <= 60
        ? 20
        : scanAgeMin <= 180
          ? 15
          : scanAgeMin <= 360
            ? 10
            : scanAgeMin <= 720
              ? 5
              : 0;

  const has24hRange = Boolean(
    item &&
      item.low24hPrice &&
      item.low24hPrice > 0 &&
      item.high24hPrice &&
      item.high24hPrice > 0 &&
      item.avg24hPrice &&
      item.avg24hPrice > 0,
  );
  const spikeRatio =
    item?.lastLowPrice && item?.avg24hPrice && item.avg24hPrice > 0
      ? Math.round((item.lastLowPrice / item.avg24hPrice) * 100) / 100
      : 1;
  const isPriceSpikeWarning = Boolean(
    item &&
      !item.isNoFlea &&
      ((offerCount <= 2 && spikeRatio >= 1.4) ||
        spikeRatio >= 1.6 ||
        (offerCount <= 1 && !has24hRange && (scanAgeMin === null || scanAgeMin > 360))),
  );

  const stabilityPts =
    (has24hRange ? 10 : 0) +
    (spikeRatio <= 1.25 ? 10 : spikeRatio <= 1.5 ? 5 : 0) -
    (isPriceSpikeWarning ? 15 : 0);
  const score = Math.max(0, Math.min(100, offerPts + recencyPts + stabilityPts));

  let tier: MarketActivityTier = "thin";
  if (offerCount >= 20 && !isPriceSpikeWarning && score >= 75) {
    tier = "hot";
  } else if (offerCount >= 10 && !isPriceSpikeWarning && score >= 60) {
    tier = "active";
  } else if (offerCount >= 4 && !isPriceSpikeWarning && score >= 40) {
    tier = "normal";
  }

  const labelKo =
    tier === "hot"
      ? "매우 활발"
      : tier === "active"
        ? "활발"
        : tier === "normal"
          ? "보통"
          : "희소·주의";

  return {
    score,
    tier,
    labelKo,
    offerCount,
    scanAgeMin,
    spikeRatio,
    isPriceSpikeWarning,
    has24hRange,
  };
}

export interface EvaluatedRecipeItem {
  itemId: string;
  item: FleaMarketItem | null;
  count: number;
  isTool: boolean;
  unitPriceRUB: number;
  totalPriceRUB: number;
  buySource: BuySourceKind;
  buyTraderId?: string;
  buyTraderLevel?: number;
}

export interface EvaluatedCraft {
  id: string;
  stationId: string;
  stationNameKo: string;
  level: number;
  durationSec: number;
  productItem: FleaMarketItem | null;
  productId: string;
  productCount: number;
  materials: EvaluatedRecipeItem[];
  tools: EvaluatedRecipeItem[];
  missingPrice: boolean;
  materialCost: number;
  outputGross: number;
  outputFee: number;
  outputNet: number;
  sellTarget: "flea" | "trader" | "none";
  netProfit: number;
  profitPerHour: number;
  roiPercent: number;
  canCraftNow: boolean;
  isNeededForProgress: boolean;
  neededRemainingCount: number;
  activity: MarketActivityInfo;
}

export function evaluateCrafts(params: {
  catalog: EconomyCatalog;
  snapshot: FleaMarketSnapshot;
  hideoutById: Record<string, HideoutStationSpec>;
  hideoutLevels: Record<string, number>;
  neededAggById: Record<string, AggregatedNeededItem>;
  hasIntelCenterLv3: boolean;
  maxTraderLevel: number;
  includeFlea: boolean;
  basis: "lastLow" | "avg24h";
}): EvaluatedCraft[] {
  const {
    catalog,
    snapshot,
    hideoutById,
    hideoutLevels,
    neededAggById,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
  } = params;

  const out: EvaluatedCraft[] = [];

  for (const craft of catalog.crafts) {
    const productId = craft.productItem?.item;
    if (!productId) continue;
    const productCount = Math.max(1, craft.productItem?.count ?? 1);
    const productItem = snapshot.itemsById[productId] ?? null;

    const materials: EvaluatedRecipeItem[] = [];
    const tools: EvaluatedRecipeItem[] = [];
    let materialCost = 0;
    let missingPrice = false;

    for (const req of craft.requiredItems ?? []) {
      const reqItem = snapshot.itemsById[req.item] ?? null;
      const count = Math.max(1, req.count ?? 1);
      const isTool = Boolean(req.attributes && req.attributes.tool === true);
      if (isTool) {
        tools.push({
          itemId: req.item,
          item: reqItem,
          count,
          isTool: true,
          unitPriceRUB: 0,
          totalPriceRUB: 0,
          buySource: "none",
        });
        continue;
      }

      const buyOpt = getBestBuyOption(reqItem ?? undefined, {
        maxTraderLevel,
        includeFlea,
        basis,
      });
      if (buyOpt.priceRUB <= 0) {
        missingPrice = true;
      }
      const total = buyOpt.priceRUB * count;
      materialCost += total;
      materials.push({
        itemId: req.item,
        item: reqItem,
        count,
        isTool: false,
        unitPriceRUB: buyOpt.priceRUB,
        totalPriceRUB: total,
        buySource: buyOpt.source,
        buyTraderId: buyOpt.traderId,
        buyTraderLevel: buyOpt.minTraderLevel,
      });
    }

    let outputGross = 0;
    let outputFee = 0;
    let outputNet = 0;
    let sellTarget: "flea" | "trader" | "none" = "none";

    if (productItem) {
      const unitFlea = !productItem.isNoFlea
        ? basis === "avg24h"
          ? productItem.avg24hPrice || productItem.lastLowPrice || 0
          : productItem.lastLowPrice || productItem.avg24hPrice || 0
        : 0;
      const unitFee =
        unitFlea > 0
          ? calculateFleaFee(
              productItem.basePrice,
              unitFlea,
              snapshot.sellOfferFeeRate,
              snapshot.sellRequirementFeeRate,
              hasIntelCenterLv3,
            )
          : 0;
      const fleaNetTotal = unitFlea > 0 ? Math.max(0, (unitFlea - unitFee) * productCount) : 0;
      const traderTotal = (productItem.bestTraderOffer?.priceRUB ?? 0) * productCount;

      if (fleaNetTotal > traderTotal && fleaNetTotal > 0) {
        sellTarget = "flea";
        outputGross = unitFlea * productCount;
        outputFee = unitFee * productCount;
        outputNet = fleaNetTotal;
      } else if (traderTotal > 0) {
        sellTarget = "trader";
        outputGross = traderTotal;
        outputFee = 0;
        outputNet = traderTotal;
      }
    }

    const durationSec = Math.max(60, craft.duration ?? 60);
    const netProfit = outputNet - materialCost;
    const profitPerHour = Math.round(netProfit / (durationSec / 3600));
    const roiPercent = materialCost > 0 ? Math.round((netProfit / materialCost) * 1000) / 10 : 0;

    const stationSpec = hideoutById[craft.station];
    const currentLv = hideoutLevels[craft.station] ?? 0;
    const needed = neededAggById[productId];

    out.push({
      id: craft.id,
      stationId: craft.station,
      stationNameKo: stationSpec?.nameKo ?? craft.station.slice(-6),
      level: Math.max(1, craft.level ?? 1),
      durationSec,
      productItem,
      productId,
      productCount,
      materials,
      tools,
      missingPrice,
      materialCost,
      outputGross,
      outputFee,
      outputNet,
      sellTarget,
      netProfit,
      profitPerHour,
      roiPercent,
      canCraftNow: currentLv >= Math.max(1, craft.level ?? 1),
      isNeededForProgress: Boolean(needed && needed.totalFirCount > 0),
      neededRemainingCount: needed?.totalFirCount ?? 0,
      activity: evaluateMarketActivity(productItem),
    });
  }

  return out;
}

export interface EvaluatedBarter {
  id: string;
  traderId: string;
  minTraderLevel: number;
  buyLimit: number | null;
  taskUnlockId: string | null;
  offeredItem: FleaMarketItem | null;
  offeredId: string;
  offeredCount: number;
  materials: EvaluatedRecipeItem[];
  missingPrice: boolean;
  materialCost: number;
  directBuyPrice: number;
  directBuySource: BuySourceKind;
  savingsVsBuy: number;
  fleaNetValue: number;
  traderSellValue: number;
  bestSellProfit: number;
  bestSellTarget: "flea" | "trader" | "none";
  isNeededForProgress: boolean;
  neededRemainingCount: number;
  activity: MarketActivityInfo;
}

export function evaluateBarters(params: {
  catalog: EconomyCatalog;
  snapshot: FleaMarketSnapshot;
  neededAggById: Record<string, AggregatedNeededItem>;
  hasIntelCenterLv3: boolean;
  maxTraderLevel: number;
  includeFlea: boolean;
  basis: "lastLow" | "avg24h";
}): EvaluatedBarter[] {
  const {
    catalog,
    snapshot,
    neededAggById,
    hasIntelCenterLv3,
    maxTraderLevel,
    includeFlea,
    basis,
  } = params;

  const out: EvaluatedBarter[] = [];

  for (const barter of catalog.barters) {
    const offeredId = barter.offeredItem?.item;
    if (!offeredId) continue;
    const offeredCount = Math.max(1, barter.offeredItem?.count ?? 1);
    const offeredItem = snapshot.itemsById[offeredId] ?? null;

    const materials: EvaluatedRecipeItem[] = [];
    let materialCost = 0;
    let missingPrice = false;

    for (const req of barter.requiredItems ?? []) {
      const reqItem = snapshot.itemsById[req.item] ?? null;
      const count = Math.max(1, req.count ?? 1);
      const buyOpt = getBestBuyOption(reqItem ?? undefined, {
        maxTraderLevel,
        includeFlea,
        basis,
      });
      if (buyOpt.priceRUB <= 0) {
        missingPrice = true;
      }
      const total = buyOpt.priceRUB * count;
      materialCost += total;
      materials.push({
        itemId: req.item,
        item: reqItem,
        count,
        isTool: false,
        unitPriceRUB: buyOpt.priceRUB,
        totalPriceRUB: total,
        buySource: buyOpt.source,
        buyTraderId: buyOpt.traderId,
        buyTraderLevel: buyOpt.minTraderLevel,
      });
    }

    const directOpt = getBestBuyOption(offeredItem ?? undefined, {
      maxTraderLevel,
      includeFlea,
      basis,
    });
    const directBuyPrice = directOpt.priceRUB * offeredCount;
    const savingsVsBuy = directBuyPrice > 0 ? directBuyPrice - materialCost : 0;

    let fleaNetValue = 0;
    let traderSellValue = 0;
    if (offeredItem) {
      const unitFlea = !offeredItem.isNoFlea
        ? basis === "avg24h"
          ? offeredItem.avg24hPrice || offeredItem.lastLowPrice || 0
          : offeredItem.lastLowPrice || offeredItem.avg24hPrice || 0
        : 0;
      if (unitFlea > 0) {
        const fee = calculateFleaFee(
          offeredItem.basePrice,
          unitFlea,
          snapshot.sellOfferFeeRate,
          snapshot.sellRequirementFeeRate,
          hasIntelCenterLv3,
        );
        fleaNetValue = Math.max(0, (unitFlea - fee) * offeredCount);
      }
      traderSellValue = (offeredItem.bestTraderOffer?.priceRUB ?? 0) * offeredCount;
    }

    const bestSellTarget: "flea" | "trader" | "none" =
      fleaNetValue > traderSellValue && fleaNetValue > 0
        ? "flea"
        : traderSellValue > 0
          ? "trader"
          : "none";
    const bestSellValue = Math.max(fleaNetValue, traderSellValue);
    const bestSellProfit = bestSellValue > 0 ? bestSellValue - materialCost : 0;
    const needed = neededAggById[offeredId];

    out.push({
      id: barter.id,
      traderId: barter.trader,
      minTraderLevel: Math.max(1, barter.minTraderLevel ?? 1),
      buyLimit: typeof barter.buyLimit === "number" && barter.buyLimit > 0 ? barter.buyLimit : null,
      taskUnlockId: barter.taskUnlock || null,
      offeredItem,
      offeredId,
      offeredCount,
      materials,
      missingPrice,
      materialCost,
      directBuyPrice,
      directBuySource: directOpt.source,
      savingsVsBuy,
      fleaNetValue,
      traderSellValue,
      bestSellProfit,
      bestSellTarget,
      isNeededForProgress: Boolean(needed && needed.totalCount > 0),
      neededRemainingCount: needed?.totalCount ?? 0,
      activity: evaluateMarketActivity(offeredItem),
    });
  }

  return out;
}

export interface EvaluatedTraderFlip {
  id: string;
  item: FleaMarketItem;
  traderId: string;
  minTraderLevel: number;
  buyCurrency: string;
  buyPriceOriginal: number;
  buyPriceRUB: number;
  buyLimit: number | null;
  taskUnlockId: string | null;
  isUnlocked: boolean;
  sellPriceGross: number;
  fleaFee: number;
  feeRatePercent: number;
  sellPriceNet: number;
  unitProfit: number;
  roiPercent: number;
  restockTotalCost: number | null;
  restockTotalFee: number | null;
  restockTotalProfit: number | null;
  profitPerSlot: number;
  isGunOrPreset: boolean;
  activity: MarketActivityInfo;
  compositeRankScore: number;
}

export function evaluateTraderFlips(params: {
  snapshot: FleaMarketSnapshot;
  hasIntelCenterLv3: boolean;
  maxTraderLevel: number;
  basis: "lastLow" | "avg24h";
  conservativeSellPrice?: boolean;
  completedQuestIds?: ReadonlySet<string>;
  onlyUnlocked?: boolean;
}): EvaluatedTraderFlip[] {
  const {
    snapshot,
    hasIntelCenterLv3,
    maxTraderLevel,
    basis,
    conservativeSellPrice = false,
    completedQuestIds,
    onlyUnlocked = false,
  } = params;

  const nowMs = Date.now();
  const out: EvaluatedTraderFlip[] = [];

  for (const item of snapshot.items) {
    if (item.isNoFlea || item.buyFromTrader.length === 0) continue;

    let sellPriceGross = 0;
    if (
      conservativeSellPrice &&
      item.lastLowPrice &&
      item.lastLowPrice > 0 &&
      item.avg24hPrice &&
      item.avg24hPrice > 0
    ) {
      sellPriceGross = Math.min(item.lastLowPrice, item.avg24hPrice);
    } else if (basis === "avg24h") {
      sellPriceGross = item.avg24hPrice || item.lastLowPrice || 0;
    } else {
      sellPriceGross = item.lastLowPrice || item.avg24hPrice || 0;
    }
    if (sellPriceGross <= 0) continue;

    // buyFromTrader is already sorted ascending by priceRUB
    const bestOffer = item.buyFromTrader.find((offer) => {
      if (offer.priceRUB <= 0 || offer.minTraderLevel > maxTraderLevel) return false;
      if (onlyUnlocked && offer.taskUnlock && !completedQuestIds?.has(offer.taskUnlock)) {
        return false;
      }
      return true;
    });
    if (!bestOffer) continue;

    const fleaFee = calculateFleaFee(
      item.basePrice,
      sellPriceGross,
      snapshot.sellOfferFeeRate,
      snapshot.sellRequirementFeeRate,
      hasIntelCenterLv3,
    );
    const sellPriceNet = Math.max(0, sellPriceGross - fleaFee);
    const unitProfit = sellPriceNet - bestOffer.priceRUB;
    const feeRatePercent = Math.round((fleaFee / sellPriceGross) * 1000) / 10;
    const roiPercent = Math.round((unitProfit / bestOffer.priceRUB) * 1000) / 10;

    const buyLimit =
      bestOffer.buyLimit && bestOffer.buyLimit > 0 ? bestOffer.buyLimit : null;
    const restockTotalCost = buyLimit ? bestOffer.priceRUB * buyLimit : null;
    const restockTotalFee = buyLimit ? fleaFee * buyLimit : null;
    const restockTotalProfit = buyLimit ? unitProfit * buyLimit : null;
    const profitPerSlot = Math.round(unitProfit / Math.max(1, item.slots));
    const isGunOrPreset = item.types.includes("gun") || item.types.includes("preset");
    const isUnlocked = !bestOffer.taskUnlock || Boolean(completedQuestIds?.has(bestOffer.taskUnlock));

    const activity = evaluateMarketActivity(item, nowMs);
    const tierMult =
      activity.tier === "hot"
        ? 1.3
        : activity.tier === "active"
          ? 1.15
          : activity.tier === "normal"
            ? 0.85
            : 0.3;
    const spikeMult = activity.isPriceSpikeWarning ? 0.15 : 1;
    const baseProfitMetric = restockTotalProfit !== null ? restockTotalProfit : unitProfit;
    const compositeRankScore =
      unitProfit > 0
        ? Math.round(
            baseProfitMetric *
              Math.pow(Math.max(5, activity.score) / 100, 1.5) *
              tierMult *
              spikeMult,
          )
        : unitProfit;

    out.push({
      id: `${item.id}:${bestOffer.traderId}:${bestOffer.minTraderLevel}`,
      item,
      traderId: bestOffer.traderId,
      minTraderLevel: bestOffer.minTraderLevel,
      buyCurrency: bestOffer.currency,
      buyPriceOriginal: bestOffer.price,
      buyPriceRUB: bestOffer.priceRUB,
      buyLimit,
      taskUnlockId: bestOffer.taskUnlock ?? null,
      isUnlocked,
      sellPriceGross,
      fleaFee,
      feeRatePercent,
      sellPriceNet,
      unitProfit,
      roiPercent,
      restockTotalCost,
      restockTotalFee,
      restockTotalProfit,
      profitPerSlot,
      isGunOrPreset,
      activity,
      compositeRankScore,
    });
  }

  return out;
}

export function formatDurationKo(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (h > 0 && m > 0) return `${h}시간 ${m}분`;
  if (h > 0) return `${h}시간`;
  if (m > 0 && rem > 0) return `${m}분 ${rem}초`;
  if (m > 0) return `${m}분`;
  return `${rem}초`;
}
