import type {
  FleaMarketItem,
  FleaMarketSnapshot,
  MarketGameMode,
  TraderBuyOffer,
  TraderSellOffer,
} from "../types/tarkov";

interface RawSellToTrader {
  trader?: string;
  price?: number;
  priceRUB?: number;
  currency?: string;
}

interface RawBuyFromTrader {
  trader?: string;
  price?: number;
  priceRUB?: number;
  currency?: string;
  minTraderLevel?: number;
  taskUnlock?: string | null;
  buyLimit?: number | null;
}

export interface RawSlotFilter {
  allowedItems?: string[];
  allowedCategories?: string[];
  excludedItems?: string[];
  excludedCategories?: string[];
}

export interface RawModSlot {
  id: string;
  name?: string;
  nameId?: string;
  required?: boolean;
  filters?: RawSlotFilter;
}

export interface RawMarketItem {
  id: string;
  normalizedName?: string;
  name?: string;
  shortName?: string;
  iconLink?: string;
  gridImageLink?: string;
  baseImageLink?: string;
  inspectImageLink?: string;
  image512pxLink?: string;
  image8xLink?: string;
  description?: string;
  wikiLink?: string | null;
  width?: number;
  height?: number;
  weight?: number;
  types?: string[];
  categories?: string[];
  basePrice?: number;
  lastLowPrice?: number | null;
  avg24hPrice?: number | null;
  low24hPrice?: number | null;
  high24hPrice?: number | null;
  changeLast48hPercent?: number | null;
  lastOfferCount?: number | null;
  minLevelForFlea?: number | null;
  updated?: string | null;
  lastScan?: string | null;
  conflictingItems?: string[];
  conflictingSlotIds?: string[];
  containsItems?: { item: string; count?: number }[];
  properties?: Record<string, unknown>;
  sellToTrader?: RawSellToTrader[];
  buyFromTrader?: RawBuyFromTrader[];
}

export interface RawMarketBundle {
  mode: MarketGameMode;
  rawItems: Record<string, RawMarketItem>;
  ko: Record<string, string>;
  en: Record<string, string>;
  sellOfferFeeRate: number;
  sellRequirementFeeRate: number;
  serverLastModified: string | null;
  fetchedAtMs: number;
}

interface RawItemsResponse {
  data?: {
    items?: Record<string, RawMarketItem>;
    fleaMarket?: {
      sellOfferFeeRate?: number;
      sellRequirementFeeRate?: number;
    };
  };
}

interface TranslationBundle {
  ko: Record<string, string>;
  en: Record<string, string>;
}

const CACHE_TTL_MS = 60_000;

let translationsCache: TranslationBundle | null = null;
let translationsPending: Promise<TranslationBundle> | null = null;

const rawBundleCache: Record<MarketGameMode, RawMarketBundle | null> = {
  regular: null,
  pve: null,
};
const rawBundlePending: Record<MarketGameMode, Promise<RawMarketBundle> | null> = {
  regular: null,
  pve: null,
};

const snapshotCache: Record<MarketGameMode, FleaMarketSnapshot | null> = {
  regular: null,
  pve: null,
};

async function loadTranslations(): Promise<TranslationBundle> {
  if (translationsCache) return translationsCache;
  if (translationsPending) return translationsPending;

  translationsPending = Promise.all([
    fetch("https://json.tarkov.dev/regular/items_ko", { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`한국어 아이템 사전 로드 실패 (${r.status})`);
      return r.json() as Promise<{ data?: Record<string, string> }>;
    }),
    fetch("https://json.tarkov.dev/regular/items_en", { cache: "no-cache" }).then((r) => {
      if (!r.ok) throw new Error(`영문 아이템 사전 로드 실패 (${r.status})`);
      return r.json() as Promise<{ data?: Record<string, string> }>;
    }),
  ])
    .then(([koJson, enJson]) => {
      translationsCache = {
        ko: koJson.data ?? {},
        en: enJson.data ?? {},
      };
      translationsPending = null;
      return translationsCache;
    })
    .catch((err) => {
      translationsPending = null;
      throw err;
    });

  return translationsPending;
}

export function getCachedRawMarketBundle(
  mode: MarketGameMode,
): RawMarketBundle | null {
  return rawBundleCache[mode];
}

export async function fetchRawMarketBundle(
  mode: MarketGameMode,
  options?: { force?: boolean },
): Promise<RawMarketBundle> {
  const existing = rawBundleCache[mode];
  if (!options?.force && existing && Date.now() - existing.fetchedAtMs < CACHE_TTL_MS) {
    return existing;
  }
  if (!options?.force && rawBundlePending[mode]) {
    return rawBundlePending[mode]!;
  }

  const endpoint =
    mode === "pve"
      ? "https://json.tarkov.dev/pve/items"
      : "https://json.tarkov.dev/regular/items";

  const promise = Promise.all([
    loadTranslations(),
    fetch(endpoint, { cache: "no-cache" }),
  ])
    .then(async ([translations, res]) => {
      if (!res.ok) {
        throw new Error(`아이템 데이터 조회 실패 (${mode}: HTTP ${res.status})`);
      }
      const serverLastModified = res.headers.get("last-modified");
      const json = (await res.json()) as RawItemsResponse;
      const bundle: RawMarketBundle = {
        mode,
        rawItems: json.data?.items ?? {},
        ko: translations.ko,
        en: translations.en,
        sellOfferFeeRate: json.data?.fleaMarket?.sellOfferFeeRate ?? 0.05,
        sellRequirementFeeRate: json.data?.fleaMarket?.sellRequirementFeeRate ?? 0.05,
        serverLastModified,
        fetchedAtMs: Date.now(),
      };
      rawBundleCache[mode] = bundle;
      rawBundlePending[mode] = null;
      return bundle;
    })
    .catch((err) => {
      rawBundlePending[mode] = null;
      throw err;
    });

  rawBundlePending[mode] = promise;
  return promise;
}

export function getCachedMarketSnapshot(
  mode: MarketGameMode,
): FleaMarketSnapshot | null {
  return snapshotCache[mode];
}

export async function fetchFleaMarketSnapshot(
  mode: MarketGameMode,
  options?: { force?: boolean },
): Promise<FleaMarketSnapshot> {
  const existing = snapshotCache[mode];
  if (!options?.force && existing && Date.now() - existing.fetchedAtMs < CACHE_TTL_MS) {
    return existing;
  }

  const bundle = await fetchRawMarketBundle(mode, options);
  const {
    rawItems,
    ko,
    en,
    sellOfferFeeRate,
    sellRequirementFeeRate,
    serverLastModified,
  } = bundle;
  const items: FleaMarketItem[] = [];
  const itemsById: Record<string, FleaMarketItem> = {};
  let latestItemScanIso: string | null = null;
  let fleaPricedCount = 0;

  for (const [id, raw] of Object.entries(rawItems)) {
    const nameKey = raw.name ?? `${id} Name`;
    const shortKey = raw.shortName ?? `${id} ShortName`;
    const nameKo = ko[nameKey] || en[nameKey] || raw.normalizedName || id;
    const nameEn = en[nameKey] || raw.normalizedName || id;
    const shortNameKo = ko[shortKey] || en[shortKey] || nameKo;
    const shortNameEn = en[shortKey] || nameEn;

    const width = typeof raw.width === "number" && raw.width > 0 ? raw.width : 1;
    const height = typeof raw.height === "number" && raw.height > 0 ? raw.height : 1;
    const slots = Math.max(1, width * height);
    const types = Array.isArray(raw.types) ? raw.types : [];
    const isNoFlea = types.includes("noFlea");

    const sellToTrader: TraderSellOffer[] = (raw.sellToTrader ?? [])
      .filter((s) => Boolean(s.trader) && typeof s.priceRUB === "number" && s.priceRUB > 0)
      .map((s) => ({
        traderId: s.trader!,
        price: typeof s.price === "number" ? s.price : s.priceRUB ?? 0,
        priceRUB: s.priceRUB ?? 0,
        currency: s.currency || "RUB",
      }))
      .sort((a, b) => b.priceRUB - a.priceRUB);

    const buyFromTrader: TraderBuyOffer[] = (raw.buyFromTrader ?? [])
      .filter((b) => Boolean(b.trader) && typeof b.priceRUB === "number" && b.priceRUB > 0)
      .map((b) => ({
        traderId: b.trader!,
        price: typeof b.price === "number" ? b.price : b.priceRUB ?? 0,
        priceRUB: b.priceRUB ?? 0,
        currency: b.currency || "RUB",
        minTraderLevel:
          typeof b.minTraderLevel === "number" && b.minTraderLevel >= 1 ? b.minTraderLevel : 1,
        taskUnlock: typeof b.taskUnlock === "string" && b.taskUnlock ? b.taskUnlock : null,
        buyLimit: typeof b.buyLimit === "number" && b.buyLimit > 0 ? b.buyLimit : null,
      }))
      .sort((a, b) => a.priceRUB - b.priceRUB);

    const lastLowPrice =
      typeof raw.lastLowPrice === "number" && raw.lastLowPrice > 0 ? raw.lastLowPrice : null;
    const avg24hPrice =
      typeof raw.avg24hPrice === "number" && raw.avg24hPrice > 0 ? raw.avg24hPrice : null;

    if (lastLowPrice !== null || avg24hPrice !== null) {
      fleaPricedCount += 1;
    }

    const candidateIso = raw.lastScan || raw.updated || null;
    if (candidateIso && (!latestItemScanIso || candidateIso > latestItemScanIso)) {
      latestItemScanIso = candidateIso;
    }

    const entry: FleaMarketItem = {
      id,
      normalizedName: raw.normalizedName || id,
      nameKo,
      nameEn,
      shortNameKo,
      shortNameEn,
      iconLink:
        raw.iconLink ||
        raw.gridImageLink ||
        `https://assets.tarkov.dev/${id}-icon.webp`,
      baseImageLink:
        raw.baseImageLink || `https://assets.tarkov.dev/${id}-base-image.webp`,
      inspectImageLink:
        raw.inspectImageLink || `https://assets.tarkov.dev/${id}-image.webp`,
      image512pxLink:
        raw.image512pxLink || `https://assets.tarkov.dev/${id}-512.webp`,
      weight: typeof raw.weight === "number" && Number.isFinite(raw.weight) ? raw.weight : 0,
      descriptionKo:
        typeof raw.description === "string" ? ko[raw.description] || en[raw.description] || "" : "",
      wikiLink: raw.wikiLink ?? null,
      width,
      height,
      slots,
      types,
      isNoFlea,
      basePrice: typeof raw.basePrice === "number" && raw.basePrice > 0 ? raw.basePrice : 0,
      lastLowPrice,
      avg24hPrice,
      low24hPrice:
        typeof raw.low24hPrice === "number" && raw.low24hPrice > 0 ? raw.low24hPrice : null,
      high24hPrice:
        typeof raw.high24hPrice === "number" && raw.high24hPrice > 0 ? raw.high24hPrice : null,
      changeLast48hPercent:
        typeof raw.changeLast48hPercent === "number" && Number.isFinite(raw.changeLast48hPercent)
          ? raw.changeLast48hPercent
          : null,
      lastOfferCount:
        typeof raw.lastOfferCount === "number" && raw.lastOfferCount >= 0
          ? raw.lastOfferCount
          : null,
      minLevelForFlea:
        typeof raw.minLevelForFlea === "number" && raw.minLevelForFlea > 0
          ? raw.minLevelForFlea
          : null,
      updated: raw.updated ?? null,
      lastScan: raw.lastScan ?? null,
      sellToTrader,
      bestTraderOffer: sellToTrader[0] ?? null,
      buyFromTrader,
      bestTraderBuyOffer: buyFromTrader[0] ?? null,
    };

    items.push(entry);
    itemsById[id] = entry;
  }

  const snapshot: FleaMarketSnapshot = {
    mode,
    items,
    itemsById,
    fetchedAtMs: Date.now(),
    serverLastModified,
    latestItemScanIso,
    sellOfferFeeRate,
    sellRequirementFeeRate,
    totalItems: items.length,
    fleaPricedCount,
  };

  snapshotCache[mode] = snapshot;
  return snapshot;
}

export function calculateFleaFee(
  basePrice: number,
  offerPrice: number,
  sellOfferFeeRate = 0.05,
  sellReqFeeRate = 0.05,
  hasIntelCenterLv3 = false,
): number {
  if (basePrice <= 0 || offerPrice <= 0) return 0;
  const vo = basePrice;
  const vr = offerPrice;
  const po = vr >= vo ? Math.log10(vo / vr) : Math.pow(Math.log10(vo / vr), 1.08);
  const pr = vr >= vo ? Math.pow(Math.log10(vr / vo), 1.08) : Math.log10(vr / vo);
  let fee =
    vo * sellOfferFeeRate * Math.pow(4, po) +
    vr * sellReqFeeRate * Math.pow(4, pr);
  if (hasIntelCenterLv3) fee *= 0.7;
  return Math.max(0, Math.round(fee));
}

export interface SellStrategyEvaluation {
  fleaGross: number;
  canSellOnFlea: boolean;
  fleaFee: number;
  fleaNet: number;
  traderPrice: number;
  recommendation: "flea" | "trader" | "none";
  bestNetPrice: number;
  advantageRub: number;
  pricePerSlot: number;
  fleaPerSlot: number;
}

export function evaluateSellStrategy(
  item: FleaMarketItem,
  snapshot: FleaMarketSnapshot,
  hasIntelCenterLv3 = false,
  basis: "lastLow" | "avg24h" = "lastLow",
): SellStrategyEvaluation {
  const fleaGross =
    basis === "avg24h"
      ? item.avg24hPrice || item.lastLowPrice || 0
      : item.lastLowPrice || item.avg24hPrice || 0;
  const canSellOnFlea = !item.isNoFlea && fleaGross > 0;
  const fleaFee = canSellOnFlea
    ? calculateFleaFee(
        item.basePrice,
        fleaGross,
        snapshot.sellOfferFeeRate,
        snapshot.sellRequirementFeeRate,
        hasIntelCenterLv3,
      )
    : 0;
  const fleaNet = canSellOnFlea ? Math.max(0, fleaGross - fleaFee) : 0;
  const traderPrice = item.bestTraderOffer?.priceRUB ?? 0;

  let recommendation: "flea" | "trader" | "none" = "none";
  if (canSellOnFlea || traderPrice > 0) {
    recommendation = canSellOnFlea && fleaNet > traderPrice ? "flea" : "trader";
  }

  const bestNetPrice = Math.max(fleaNet, traderPrice);
  const advantageRub =
    recommendation === "flea"
      ? fleaNet - traderPrice
      : recommendation === "trader"
        ? traderPrice - fleaNet
        : 0;

  return {
    fleaGross,
    canSellOnFlea,
    fleaFee,
    fleaNet,
    traderPrice,
    recommendation,
    bestNetPrice,
    advantageRub,
    pricePerSlot: Math.round(bestNetPrice / item.slots),
    fleaPerSlot: canSellOnFlea ? Math.round(fleaGross / item.slots) : 0,
  };
}

export function formatRub(amount: number): string {
  return `${Math.round(amount).toLocaleString("ko-KR")} ₽`;
}

export function formatRelativeTimeKo(
  isoOrMs: string | number | null | undefined,
  nowMs = Date.now(),
): string {
  if (isoOrMs === null || isoOrMs === undefined || isoOrMs === "") return "-";
  const targetMs =
    typeof isoOrMs === "number" ? isoOrMs : Date.parse(isoOrMs);
  if (!Number.isFinite(targetMs)) return "-";
  const diffSec = Math.max(0, Math.floor((nowMs - targetMs) / 1000));
  if (diffSec < 60) return "방금 전";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}분 전`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}시간 전`;
  const diffDay = Math.floor(diffHr / 24);
  return `${diffDay}일 전`;
}

export function formatClockTimeKo(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${hh}:${mm}:${ss}`;
}

export interface ItemPriceHistoryPoint {
  priceMin: number;
  price: number;
  offerCount: number;
  timestamp: number;
}

const HISTORY_CACHE_TTL_MS = 5 * 60 * 1000;
const itemPriceHistoryCache = new Map<
  string,
  { fetchedAtMs: number; points: ItemPriceHistoryPoint[] }
>();

export async function fetchItemPriceHistory(
  mode: MarketGameMode,
  itemId: string,
): Promise<ItemPriceHistoryPoint[]> {
  const cacheKey = `${mode}:${itemId}`;
  const cached = itemPriceHistoryCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAtMs < HISTORY_CACHE_TTL_MS) {
    return cached.points;
  }

  const base = mode === "pve" ? "https://json.tarkov.dev/pve" : "https://json.tarkov.dev/regular";
  const res = await fetch(`${base}/prices/${encodeURIComponent(itemId)}`, {
    cache: "no-cache",
  });
  if (!res.ok) {
    throw new Error(`시세 추이 조회 실패 (${mode}: HTTP ${res.status})`);
  }

  const json = (await res.json()) as { data?: unknown } | unknown[];
  const rawList = Array.isArray(json)
    ? json
    : Array.isArray(json?.data)
      ? json.data
      : [];

  const points: ItemPriceHistoryPoint[] = [];
  for (const row of rawList) {
    if (!row || typeof row !== "object") continue;
    const rec = row as Record<string, unknown>;
    const timestamp = Number(rec.timestamp);
    const priceMin = Number(rec.priceMin ?? rec.price ?? 0);
    const price = Number(rec.price ?? rec.priceMin ?? 0);
    const offerCount = Number(rec.offerCount ?? 0);
    if (
      !Number.isFinite(timestamp) ||
      timestamp <= 0 ||
      !Number.isFinite(priceMin) ||
      priceMin < 0 ||
      !Number.isFinite(price) ||
      price < 0 ||
      !Number.isFinite(offerCount) ||
      offerCount < 0
    ) {
      continue;
    }
    points.push({ priceMin, price, offerCount, timestamp });
  }

  points.sort((a, b) => a.timestamp - b.timestamp);
  itemPriceHistoryCache.set(cacheKey, { fetchedAtMs: Date.now(), points });
  return points;
}
