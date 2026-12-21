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
