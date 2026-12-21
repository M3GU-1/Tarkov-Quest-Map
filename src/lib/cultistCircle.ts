import type { FleaMarketItem, FleaMarketSnapshot } from "../types/tarkov";
import { getBestBuyOption, type BuySourceKind } from "./economyData";

export const CULTIST_THRESHOLD_HIGH_VALUE = 350_000;
export const CULTIST_THRESHOLD_QUEST = 400_000;

export interface CultistTierEvaluation {
  totalBasePrice: number;
  timerLabelKo: string;
  rewardSummaryKo: string;
  tier: "quest_possible" | "high_value" | "mid" | "low" | "empty";
  highValueProgressPct: number;
  questProgressPct: number;
  recommendedTimerHours: 6 | 14 | null;
}

export function evaluateCultistTier(totalBasePrice: number): CultistTierEvaluation {
  const base = Math.max(0, Math.round(totalBasePrice));
  const highValueProgressPct = Math.min(100, Math.round((base / CULTIST_THRESHOLD_HIGH_VALUE) * 100));
  const questProgressPct = Math.min(100, Math.round((base / CULTIST_THRESHOLD_QUEST) * 100));

  if (base <= 0) {
    return {
      totalBasePrice: 0,
      timerLabelKo: "아이템 추가 필요",
      rewardSummaryKo: "최대 5개 아이템의 기준가(Base Price) 합계를 계산합니다",
      tier: "empty",
      highValueProgressPct: 0,
      questProgressPct: 0,
      recommendedTimerHours: null,
    };
  }
  if (base >= CULTIST_THRESHOLD_QUEST) {
    return {
      totalBasePrice: base,
      timerLabelKo: "14시간 (75%) / 6시간 (25%)",
      rewardSummaryKo: "활성 퀘스트 · 미완 하이드아웃 FIR 아이템 보상 확률 25% 구간 달성!",
      tier: "quest_possible",
      highValueProgressPct: 100,
      questProgressPct: 100,
      recommendedTimerHours: 6,
    };
  }
  if (base >= CULTIST_THRESHOLD_HIGH_VALUE) {
    return {
      totalBasePrice: base,
      timerLabelKo: "14시간 (고가치 확정)",
      rewardSummaryKo: "희귀 열쇠 · 키카드 · 고가 아이템 구간 (400,000₽ 도달 시 6시간 확률 해금)",
      tier: "high_value",
      highValueProgressPct: 100,
      questProgressPct,
      recommendedTimerHours: 14,
    };
  }
  if (base >= 200_001) {
    return {
      totalBasePrice: base,
      timerLabelKo: "8 ~ 12시간",
      rewardSummaryKo: "중상위 전리품 구간",
      tier: "mid",
      highValueProgressPct,
      questProgressPct,
      recommendedTimerHours: null,
    };
  }
  if (base >= 100_001) {
    return {
      totalBasePrice: base,
      timerLabelKo: "5시간",
      rewardSummaryKo: "중급 전리품 구간",
      tier: "mid",
      highValueProgressPct,
      questProgressPct,
      recommendedTimerHours: null,
    };
  }
  if (base >= 10_000) {
    return {
      totalBasePrice: base,
      timerLabelKo: "3 ~ 4시간",
      rewardSummaryKo: "일반 전리품 구간",
      tier: "low",
      highValueProgressPct,
      questProgressPct,
      recommendedTimerHours: null,
    };
  }
  return {
    totalBasePrice: base,
    timerLabelKo: "2시간",
    rewardSummaryKo: "최하위 전리품 구간",
    tier: "low",
    highValueProgressPct,
    questProgressPct,
    recommendedTimerHours: null,
  };
}

export interface CultistCandidateItem {
  item: FleaMarketItem;
  buyPriceRUB: number;
  buySource: BuySourceKind;
  buyTraderId?: string;
  buyTraderLevel?: number;
  efficiency: number;
}

export interface CultistRecipeSlot {
  item: FleaMarketItem;
  count: number;
  unitBuyPriceRUB: number;
  buySource: BuySourceKind;
  buyTraderId?: string;
  buyTraderLevel?: number;
}

export interface CultistRecipeRecommendation {
  key: string;
  slots: CultistRecipeSlot[];
  totalSlots: number;
  totalBasePrice: number;
  totalBuyCost: number;
  efficiency: number;
}

const EXCLUDED_SACRIFICE_TYPES = new Set([
  "ammo",
  "ammoBox",
  "quest",
  "preset",
  "markedOnly",
]);

export function recommendCultistRecipes(
  snapshot: FleaMarketSnapshot,
  options: {
    targetThreshold: number;
    maxTraderLevel: number;
    includeFlea: boolean;
    basis: "lastLow" | "avg24h";
    limit?: number;
  },
): CultistRecipeRecommendation[] {
  const target = options.targetThreshold;
  const minSingleBase = Math.max(20_000, Math.floor(target / 10));

  const candidates: CultistCandidateItem[] = [];
  for (const item of snapshot.items) {
    if (item.basePrice < minSingleBase) continue;
    if (item.types.some((t) => EXCLUDED_SACRIFICE_TYPES.has(t))) continue;
    if (item.types.includes("keycard") && item.basePrice < 100_000) continue;

    const buyOpt = getBestBuyOption(item, {
      maxTraderLevel: options.maxTraderLevel,
      includeFlea: options.includeFlea,
      basis: options.basis,
    });
    if (buyOpt.priceRUB <= 0) continue;

    const efficiency = item.basePrice / buyOpt.priceRUB;
    // Skip absurdly overpriced flea outliers (base << market cost)
    if (efficiency < 0.3) continue;

    candidates.push({
      item,
      buyPriceRUB: buyOpt.priceRUB,
      buySource: buyOpt.source,
      buyTraderId: buyOpt.traderId,
      buyTraderLevel: buyOpt.minTraderLevel,
      efficiency,
    });
  }

  // Pick top 24 candidates by efficiency while ensuring high-base items are represented too
  const byEff = [...candidates].sort((a, b) => b.efficiency - a.efficiency).slice(0, 22);
  const byBase = [...candidates]
    .filter((c) => c.item.basePrice >= target / 5)
    .sort((a, b) => b.efficiency - a.efficiency)
    .slice(0, 12);

  const poolMap = new Map<string, CultistCandidateItem>();
  for (const c of [...byEff, ...byBase]) {
    poolMap.set(c.item.id, c);
  }
  const pool = Array.from(poolMap.values()).sort((a, b) => b.efficiency - a.efficiency);

  const results = new Map<string, CultistRecipeRecommendation>();

  const registerRecipe = (counts: Map<string, number>, totalSlots: number) => {
    let totalBase = 0;
    let totalCost = 0;
    const slots: CultistRecipeSlot[] = [];
    for (const [id, cnt] of counts.entries()) {
      const c = poolMap.get(id);
      if (!c) return;
      totalBase += c.item.basePrice * cnt;
      totalCost += c.buyPriceRUB * cnt;
      slots.push({
        item: c.item,
        count: cnt,
        unitBuyPriceRUB: c.buyPriceRUB,
        buySource: c.buySource,
        buyTraderId: c.buyTraderId,
        buyTraderLevel: c.buyTraderLevel,
      });
    }
    if (totalBase < target || totalCost <= 0 || totalSlots > 5) return;
    slots.sort((a, b) => b.item.basePrice - a.item.basePrice);
    const key = slots.map((s) => `${s.item.id}x${s.count}`).join("+");
    if (results.has(key)) return;
    results.set(key, {
      key,
      slots,
      totalSlots,
      totalBasePrice: totalBase,
      totalBuyCost: totalCost,
      efficiency: totalBase / totalCost,
    });
  };

  // 1) Pure homogeneous combos (1..5 of the same item)
  for (const c of pool) {
    const needed = Math.ceil(target / c.item.basePrice);
    if (needed >= 1 && needed <= 5) {
      const m = new Map<string, number>();
      m.set(c.item.id, needed);
      registerRecipe(m, needed);
    }
  }

  // 2) Mixed combos of top 14 candidates (greedy fill + top-off)
  const mixPool = pool.slice(0, 14);
  for (let i = 0; i < mixPool.length; i++) {
    const a = mixPool[i];
    for (let qa = 1; qa <= 4; qa++) {
      const baseA = a.item.basePrice * qa;
      if (baseA >= target) break;
      const remSlots = 5 - qa;
      const remBase = target - baseA;
      for (let j = 0; j < mixPool.length; j++) {
        if (i === j) continue;
        const b = mixPool[j];
        const qb = Math.ceil(remBase / b.item.basePrice);
        if (qb >= 1 && qb <= remSlots) {
          const m = new Map<string, number>();
          m.set(a.item.id, qa);
          m.set(b.item.id, qb);
          registerRecipe(m, qa + qb);
        }
      }
    }
  }

  const limit = options.limit ?? 6;
  return Array.from(results.values())
    .sort((a, b) => a.totalBuyCost - b.totalBuyCost || b.efficiency - a.efficiency)
    .slice(0, limit);
}
