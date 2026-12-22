import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Crosshair,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Wrench,
  X,
} from "lucide-react";
import type { MarketGameMode, TraderInfo } from "../types/tarkov";
import {
  GUN_CLASS_FILTERS,
  POPULAR_CALIBER_IDS,
  getCompatibleModIdsForGun,
  getPartBuyPrice,
  type AmmoEntry,
  type ArsenalDataset,
  type GunClassKey,
  type ModCategoryKey,
  type MuzzleComboEntry,
  type WeaponModEntry,
} from "../lib/arsenalData";
import {
  compareOptimizationPresets,
  optimizeWeaponBuild,
  slotDisplayKo,
  type MountedModNode,
  type OptimizeGoal,
} from "../lib/weaponOptimizer";
import { formatRelativeTimeKo, formatRub } from "../lib/fleaMarket";
import { matchesKoreanQuery } from "../lib/search";

interface ArsenalViewProps {
  marketMode: MarketGameMode;
  arsenal: ArsenalDataset | null;
  loading: boolean;
  error: string | null;
  tradersById: Record<string, TraderInfo>;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onRefresh: () => void;
  onOpenItemDetail?: (itemId: string) => void;
}

type ArsenalSubTab = "ammo" | "parts" | "simulator";
type AmmoSort = "penDesc" | "dmgDesc" | "armorDmgDesc" | "speedDesc" | "priceAsc";
type PartsCategoryFilter =
  | "foregrip"
  | "pistol_grip"
  | "stock"
  | "silencer"
  | "muzzle"
  | "muzzle_combo"
  | "handguard"
  | "barrel"
  | "magazine"
  | "optic"
  | "core";
type PartsEvalMode = "recoil" | "ergo" | "balanced" | "value";

const PART_TABS: { key: PartsCategoryFilter; label: string }[] = [
  { key: "foregrip", label: "전방손잡이" },
  { key: "pistol_grip", label: "권총손잡이" },
  { key: "stock", label: "개머리판·섀시" },
  { key: "silencer", label: "소음기" },
  { key: "muzzle", label: "소염기·보정기" },
  { key: "muzzle_combo", label: "2단 총구·소음기 콤보" },
  { key: "handguard", label: "핸드가드" },
  { key: "barrel", label: "총열" },
  { key: "magazine", label: "탄창" },
  { key: "optic", label: "조준경" },
  { key: "core", label: "리시버·가스블록·장전" },
];

const CORE_CATS = new Set<ModCategoryKey>(["receiver", "gas_block", "charging_handle"]);

function penRatingText(rating: number): string {
  switch (rating) {
    case 6:
      return "즉시";
    case 5:
      return "최상";
    case 4:
      return "높음";
    case 3:
      return "보통";
    case 2:
      return "낮음";
    case 1:
      return "미흡";
    default:
      return "불가";
  }
}

export function ArsenalView({
  marketMode,
  arsenal,
  loading,
  error,
  tradersById,
  onChangeMarketMode,
  onRefresh,
  onOpenItemDetail,
}: ArsenalViewProps) {
  const [subTab, setSubTab] = useState<ArsenalSubTab>("ammo");
  const [basis, setBasis] = useState<"lastLow" | "avg24h">("lastLow");
  const [maxTraderLevel, setMaxTraderLevel] = useState<number>(4);
  const [includeFlea, setIncludeFlea] = useState(true);

  // Ammo tab
  const [caliberFilter, setCaliberFilter] = useState<string>("all");
  const [ammoQuery, setAmmoQuery] = useState("");
  const [ammoSort, setAmmoSort] = useState<AmmoSort>("penDesc");

  // Parts tab
  const [partsCat, setPartsCat] = useState<PartsCategoryFilter>("foregrip");
  const [partsEvalMode, setPartsEvalMode] = useState<PartsEvalMode>("recoil");
  const [partsGunFilter, setPartsGunFilter] = useState<string>("all");
  const [partsQuery, setPartsQuery] = useState("");

  // Simulator tab
  const [gunClassFilter, setGunClassFilter] = useState<GunClassKey | "all">("ar");
  const [gunSearch, setGunSearch] = useState("");
  const [selectedGunId, setSelectedGunId] = useState<string>("5447a9cd4bdc2dbd208b4567"); // M4A1 default
  const [goal, setGoal] = useState<OptimizeGoal>("recoil");
  const [recoilWeight, setRecoilWeight] = useState<number>(65);
  const [requireSilencer, setRequireSilencer] = useState<boolean>(false);
  const [includeOptics, setIncludeOptics] = useState<boolean>(false);
  const [includeIronSights, setIncludeIronSights] = useState<boolean>(true);
  const [includeMagazine, setIncludeMagazine] = useState<boolean>(false);
  const [includeTactical, setIncludeTactical] = useState<boolean>(false);
  const [onlyPurchasable, setOnlyPurchasable] = useState<boolean>(true);
  const [pinnedSlots, setPinnedSlots] = useState<Record<string, string | null>>({});

  useEffect(() => {
    setPinnedSlots({});
  }, [selectedGunId, marketMode]);

  useEffect(() => {
    if (!arsenal) return;
    if (!arsenal.gunsById[selectedGunId] && arsenal.guns.length > 0) {
      setSelectedGunId(arsenal.guns[0].id);
    }
  }, [arsenal, selectedGunId]);

  const priceOpts = useMemo(
    () => ({ maxTraderLevel, includeFlea, basis }),
    [maxTraderLevel, includeFlea, basis],
  );

  const formatBuyBadge = (info: {
    priceRUB: number;
    source: "trader" | "flea" | "none";
    traderId?: string;
    traderLevel?: number;
  }) => {
    if (info.priceRUB <= 0) return "거래불가/품절";
    if (info.source === "trader" && info.traderId) {
      const name = tradersById[info.traderId]?.nameKo ?? "상인";
      return `${formatRub(info.priceRUB)} · ${name} LL${info.traderLevel ?? 1}`;
    }
    return `${formatRub(info.priceRUB)} · 플리`;
  };

  // --- Ammo Filtering ---
  const popularCalibers = useMemo(
    () => (arsenal?.calibers ?? []).filter((c) => POPULAR_CALIBER_IDS.has(c.id)),
    [arsenal],
  );
  const otherCalibers = useMemo(
    () => (arsenal?.calibers ?? []).filter((c) => !POPULAR_CALIBER_IDS.has(c.id)),
    [arsenal],
  );

  const filteredAmmos = useMemo(() => {
    if (!arsenal) return [];
    const q = ammoQuery.trim();
    const list = arsenal.ammos.filter((a) => {
      if (caliberFilter !== "all" && a.caliber !== caliberFilter) return false;
      if (q && !matchesKoreanQuery(q, [a.nameKo, a.nameEn, a.shortNameKo, a.caliberLabel])) {
        return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      switch (ammoSort) {
        case "dmgDesc":
          return b.totalDamage - a.totalDamage || b.penetrationPower - a.penetrationPower;
        case "armorDmgDesc":
          return b.armorDamage - a.armorDamage || b.penetrationPower - a.penetrationPower;
        case "speedDesc":
          return b.initialSpeed - a.initialSpeed;
        case "priceAsc": {
          const pa = getPartBuyPrice(a, priceOpts).priceRUB || Number.MAX_SAFE_INTEGER;
          const pb = getPartBuyPrice(b, priceOpts).priceRUB || Number.MAX_SAFE_INTEGER;
          return pa - pb;
        }
        default:
          return b.penetrationPower - a.penetrationPower || b.totalDamage - a.totalDamage;
      }
    });
  }, [arsenal, caliberFilter, ammoQuery, ammoSort, priceOpts]);

  // --- Parts Compatibility Set ---
  const compatibleModSet = useMemo(() => {
    if (!arsenal || partsGunFilter === "all") return null;
    return getCompatibleModIdsForGun(partsGunFilter, arsenal);
  }, [arsenal, partsGunFilter]);

  const rankedParts = useMemo<(WeaponModEntry & { buyInfo: ReturnType<typeof getPartBuyPrice>; rankScore: number })[]>(() => {
    if (!arsenal || partsCat === "muzzle_combo") return [];
    const q = partsQuery.trim();
    const filtered = arsenal.mods.filter((m) => {
      if (partsCat === "core") {
        if (!CORE_CATS.has(m.categoryKey)) return false;
      } else if (partsCat === "muzzle") {
        if (m.categoryKey !== "muzzle" && m.categoryKey !== "muzzle_adapter") return false;
      } else if (m.categoryKey !== partsCat) {
        return false;
      }
      if (compatibleModSet && !compatibleModSet.has(m.id)) return false;
      if (q && !matchesKoreanQuery(q, [m.nameKo, m.nameEn, m.shortNameKo])) return false;
      return true;
    });

    const enriched = filtered.map((m) => {
      const buyInfo = getPartBuyPrice(m, priceOpts);
      const recPts = -m.recoilModifier * 100;
      const rankScore =
        partsEvalMode === "recoil"
          ? recPts * 100 + m.ergonomics * 0.2
          : partsEvalMode === "ergo"
            ? m.ergonomics * 100 + recPts * 0.5
            : partsEvalMode === "value"
              ? (recPts * 2.5 + m.ergonomics * 0.7) / Math.max(1, (buyInfo.priceRUB || 120_000) / 10_000)
              : recPts * 2.2 + m.ergonomics * 0.9;
      return { ...m, buyInfo, rankScore };
    });

    return enriched.sort((a, b) => b.rankScore - a.rankScore || b.ergonomics - a.ergonomics);
  }, [arsenal, partsCat, compatibleModSet, partsQuery, priceOpts, partsEvalMode]);

  const rankedCombos = useMemo<(MuzzleComboEntry & { totalBuy: number; rankScore: number })[]>(() => {
    if (!arsenal || partsCat !== "muzzle_combo") return [];
    const q = partsQuery.trim();
    const filtered = arsenal.muzzleCombos.filter((c) => {
      if (compatibleModSet) {
        if (!compatibleModSet.has(c.baseMuzzle.id) || !compatibleModSet.has(c.silencer.id)) {
          return false;
        }
      }
      if (q) {
        const fields = [
          c.baseMuzzle.nameKo,
          c.baseMuzzle.nameEn,
          c.baseMuzzle.shortNameKo,
          c.silencer.nameKo,
          c.silencer.nameEn,
          c.silencer.shortNameKo,
        ];
        if (!matchesKoreanQuery(q, fields)) return false;
      }
      return true;
    });

    return filtered
      .map((c) => {
        const b1 = getPartBuyPrice(c.baseMuzzle, priceOpts).priceRUB;
        const b2 = getPartBuyPrice(c.silencer, priceOpts).priceRUB;
        const totalBuy = b1 + b2;
        const recPts = -c.combinedRecoilModifier * 100;
        const rankScore =
          partsEvalMode === "recoil"
            ? recPts * 100 + c.combinedErgonomics * 0.2
            : partsEvalMode === "ergo"
              ? c.combinedErgonomics * 100 + recPts * 0.5
              : partsEvalMode === "value"
                ? (recPts * 2.5 + c.combinedErgonomics * 0.7) / Math.max(1, (totalBuy || 200_000) / 15_000)
                : recPts * 2.2 + c.combinedErgonomics * 0.9;
        return { ...c, totalBuy, rankScore };
      })
      .sort((a, b) => b.rankScore - a.rankScore);
  }, [arsenal, partsCat, compatibleModSet, partsQuery, priceOpts, partsEvalMode]);

  // --- Simulator Calculations ---
  const filteredGuns = useMemo(() => {
    if (!arsenal) return [];
    const q = gunSearch.trim();
    return arsenal.guns.filter((g) => {
      if (gunClassFilter !== "all" && g.gunClass !== gunClassFilter) return false;
      if (q && !matchesKoreanQuery(q, [g.nameKo, g.nameEn, g.shortNameKo, g.caliberLabel])) {
        return false;
      }
      return true;
    });
  }, [arsenal, gunClassFilter, gunSearch]);

  const selectedGun = arsenal?.gunsById[selectedGunId] ?? null;

  const baseOpt = useMemo(
    () => ({
      recoilWeight,
      requireSilencer,
      includeOptics,
      includeIronSights,
      includeMagazine,
      includeTactical,
      onlyPurchasable,
      maxTraderLevel,
      includeFlea,
      basis,
      pinnedSlots,
    }),
    [
      recoilWeight,
      requireSilencer,
      includeOptics,
      includeIronSights,
      includeMagazine,
      includeTactical,
      onlyPurchasable,
      maxTraderLevel,
      includeFlea,
      basis,
      pinnedSlots,
    ],
  );

  const presetComparison = useMemo(() => {
    if (!arsenal || !selectedGun || subTab !== "simulator") return null;
    return compareOptimizationPresets(selectedGun, arsenal, {
      ...baseOpt,
      pinnedSlots: {},
    });
  }, [arsenal, selectedGun, subTab, baseOpt]);

  const activeBuild = useMemo(() => {
    if (!arsenal || !selectedGun || subTab !== "simulator") return null;
    return optimizeWeaponBuild(selectedGun, arsenal, {
      ...baseOpt,
      goal,
    });
  }, [arsenal, selectedGun, subTab, baseOpt, goal]);

  const renderSlotNodes = (nodes: MountedModNode[]) => {
    if (!arsenal) return null;
    return nodes.map((node) => {
      const price = getPartBuyPrice(node.mod, priceOpts);
      const isPinned = node.slotPath in pinnedSlots;
      const options = node.slot.allowedItems
        .map((id) => arsenal.modsById[id])
        .filter((m): m is WeaponModEntry => Boolean(m))
        .sort((a, b) => a.recoilModifier - b.recoilModifier || b.ergonomics - a.ergonomics);

      return (
        <div key={node.slotPath} className="sim-node-wrap">
          <div
            className={`sim-slot-row ${isPinned ? "is-pinned" : ""}`}
            style={{ marginLeft: Math.min(4, node.depth - 1) * 18 }}
          >
            <div className="sim-slot-meta">
              <span className="sim-slot-label">
                {slotDisplayKo(node.slot)}
                {node.slot.required && <small className="sim-req-dot">필수</small>}
              </span>
              {node.mod.iconLink && (
                <button
                  type="button"
                  className="sim-mod-icon-btn"
                  title="파츠 상세 및 큰 이미지 보기"
                  onClick={() => onOpenItemDetail?.(node.mod.id)}
                >
                  <img src={node.mod.iconLink} alt={node.mod.shortNameKo || node.mod.nameKo} className="sim-mod-icon" />
                </button>
              )}
              <select
                className="economy-select sim-mod-select"
                aria-label={`${slotDisplayKo(node.slot)} 파츠 선택`}
                value={node.mod.id}
                onChange={(e) => {
                  const val = e.target.value;
                  setPinnedSlots((prev) => ({
                    ...prev,
                    [node.slotPath]: val === "__none__" ? null : val,
                  }));
                }}
              >
                {!node.slot.required && <option value="__none__">(장착 해제)</option>}
                {options.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.shortNameKo || opt.nameKo} ({(opt.recoilModifier * 100).toFixed(1)}% /{" "}
                    {opt.ergonomics >= 0 ? `+${opt.ergonomics}` : opt.ergonomics}E)
                  </option>
                ))}
              </select>
            </div>
            <div className="sim-slot-stats">
              <span className={`sim-stat-chip ${node.mod.recoilModifier < 0 ? "rec" : ""}`}>
                {(node.mod.recoilModifier * 100).toFixed(1)}% 반동
              </span>
              <span
                className={`sim-stat-chip ${node.mod.ergonomics > 0 ? "ergo-pos" : node.mod.ergonomics < 0 ? "ergo-neg" : ""}`}
              >
                {node.mod.ergonomics >= 0 ? `+${node.mod.ergonomics}` : node.mod.ergonomics} 에르고
              </span>
              <span className="sim-slot-price">{formatBuyBadge(price)}</span>
              {isPinned && (
                <button
                  type="button"
                  className="icon-btn-sm"
                  title="고정 해제"
                  onClick={() =>
                    setPinnedSlots((prev) => {
                      const next = { ...prev };
                      delete next[node.slotPath];
                      return next;
                    })
                  }
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>
          {node.children.length > 0 && renderSlotNodes(node.children)}
        </div>
      );
    });
  };

  return (
    <main className="economy-page arsenal-page">
      <div className="economy-inner">
        {/* Top Header */}
        <section className="economy-header-card">
          <div className="economy-header-left">
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h1 style={{ margin: 0, fontSize: 19 }}>탄약 · 파츠 치트시트 &amp; 모딩 시뮬레이터</h1>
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
              {arsenal && (
                <span style={{ fontSize: 11.5, color: "var(--text-2)" }}>
                  탄약 {arsenal.ammos.length} · 총기 {arsenal.guns.length} · 파츠 {arsenal.mods.length} · 갱신:{" "}
                  {formatRelativeTimeKo(arsenal.fetchedAtMs)}
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 4 }}>
              방탄 클래스별 관통 매트릭스 · 최종 모딩(BiS) 파츠 랭킹 · 트리 DP 기반 충돌 없는 최적 모딩 탐색
            </div>
          </div>

          <div className="economy-header-controls">
            <div className="filter-pill-group">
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
            <div className="filter-pill-group">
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
            <button type="button" className="hud-pill-btn" disabled={loading} onClick={onRefresh}>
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
            aria-selected={subTab === "ammo"}
            className={`economy-subtab ${subTab === "ammo" ? "active" : ""}`}
            onClick={() => setSubTab("ammo")}
          >
            <Shield size={14} />
            <span>탄약 치트시트 ({arsenal?.ammos.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "parts"}
            className={`economy-subtab ${subTab === "parts" ? "active" : ""}`}
            onClick={() => setSubTab("parts")}
          >
            <Wrench size={14} />
            <span>최종 파츠(BiS) 치트시트 ({arsenal?.mods.length ?? 0})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={subTab === "simulator"}
            className={`economy-subtab ${subTab === "simulator" ? "active" : ""}`}
            onClick={() => setSubTab("simulator")}
          >
            <Crosshair size={14} />
            <span>최적 모딩 시뮬레이터</span>
          </button>
        </div>

        {error && (
          <div className="economy-banner error">
            <AlertCircle size={15} />
            <span>{error}</span>
          </div>
        )}

        {!arsenal && loading ? (
          <div className="economy-empty">
            <div className="spinner" />
            <div>실시간 탄약 · 총기 · 파츠 호환성 데이터를 불러오는 중...</div>
          </div>
        ) : !arsenal ? (
          <div className="economy-empty">데이터를 불러오지 못했습니다. 새로고침을 눌러주세요.</div>
        ) : subTab === "ammo" ? (
          <>
            <div className="arsenal-caliber-bar">
              <button
                type="button"
                className={`toggle-pill ${caliberFilter === "all" ? "active" : ""}`}
                onClick={() => setCaliberFilter("all")}
              >
                전체 구경
              </button>
              {popularCalibers.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`toggle-pill ${caliberFilter === c.id ? "active" : ""}`}
                  onClick={() => setCaliberFilter(c.id)}
                >
                  {c.label}
                </button>
              ))}
              {otherCalibers.length > 0 && (
                <select
                  className="economy-select"
                  style={{ height: 28, fontSize: 11.5 }}
                  aria-label="기타 구경 선택"
                  value={POPULAR_CALIBER_IDS.has(caliberFilter) || caliberFilter === "all" ? "" : caliberFilter}
                  onChange={(e) => setCaliberFilter(e.target.value || "all")}
                >
                  <option value="">기타 구경...</option>
                  {otherCalibers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label} ({c.count})
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 220px", maxWidth: 320 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="탄약 이름/구경 검색 (예: M855A1, BS, BP...)"
                  value={ammoQuery}
                  onChange={(e) => setAmmoQuery(e.target.value)}
                />
                {ammoQuery && (
                  <button type="button" className="search-clear-btn" onClick={() => setAmmoQuery("")}>
                    <X size={13} />
                  </button>
                )}
              </div>
              <select
                className="economy-select"
                aria-label="탄약 정렬"
                value={ammoSort}
                onChange={(e) => setAmmoSort(e.target.value as AmmoSort)}
              >
                <option value="penDesc">관통력 높은순</option>
                <option value="dmgDesc">총 피해량 높은순</option>
                <option value="armorDmgDesc">방탄 피해 높은순</option>
                <option value="speedDesc">탄속 빠른순</option>
                <option value="priceAsc">구매가 낮은순</option>
              </select>
              <span style={{ fontSize: 11.5, color: "var(--text-2)", marginLeft: "auto" }}>
                표시 {filteredAmmos.length}종 · 등급: 6(즉시) ~ 0(불가)
              </span>
            </div>

            <div className="arsenal-table-wrap">
              <table className="arsenal-table ammo-table">
                <thead>
                  <tr>
                    <th>탄약</th>
                    <th>구경</th>
                    <th>피해량</th>
                    <th>관통력</th>
                    <th>방탄 피해</th>
                    <th>탄속</th>
                    <th className="col-cls">1클</th>
                    <th className="col-cls">2클</th>
                    <th className="col-cls">3클</th>
                    <th className="col-cls">4클</th>
                    <th className="col-cls">5클</th>
                    <th className="col-cls">6클</th>
                    <th>구매가</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAmmos.map((a: AmmoEntry) => {
                    const price = getPartBuyPrice(a, priceOpts);
                    return (
                      <tr
                        key={a.id}
                        className="arsenal-clickable-row"
                        title="클릭하여 탄약 상세 및 큰 이미지 보기"
                        onClick={() => onOpenItemDetail?.(a.id)}
                      >
                        <td>
                          <div className="arsenal-item-cell">
                            <img src={a.iconLink} alt="" loading="lazy" />
                            <div>
                              <div className="arsenal-item-name">
                                {a.shortNameKo || a.nameKo}
                                {a.tracer && <span className="ammo-tag tracer">예광</span>}
                                {a.heavyBleedModifier > 0 && <span className="ammo-tag bleed">중출혈</span>}
                              </div>
                              <div className="arsenal-item-sub">
                                {a.recoilModifier !== 0
                                  ? `반동 ${a.recoilModifier > 0 ? "+" : ""}${Math.round(a.recoilModifier * 100)}% `
                                  : ""}
                                {a.accuracyModifier !== 0
                                  ? `명중 ${a.accuracyModifier > 0 ? "+" : ""}${Math.round(a.accuracyModifier * 100)}%`
                                  : ""}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="mono">{a.caliberLabel}</td>
                        <td className="mono bold">
                          {a.projectileCount > 1 ? `${a.damage}×${a.projectileCount}` : a.damage}
                        </td>
                        <td className="mono bold pen-val">{a.penetrationPower}</td>
                        <td className="mono">{a.armorDamage}%</td>
                        <td className="mono">{a.initialSpeed} m/s</td>
                        {a.armorRatings.map((rating, idx) => (
                          <td key={idx} className="col-cls">
                            <span
                              className={`pen-cell pen-${rating}`}
                              title={`${idx + 1}클래스 방탄: ${penRatingText(rating)}`}
                            >
                              {rating}
                            </span>
                          </td>
                        ))}
                        <td className="mono price-col">{formatBuyBadge(price)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        ) : subTab === "parts" ? (
          <>
            <div className="arsenal-caliber-bar">
              {PART_TABS.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`toggle-pill ${partsCat === t.key ? "active" : ""}`}
                  onClick={() => setPartsCat(t.key)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="economy-filter-bar">
              <div className="search-input-wrap" style={{ flex: "1 1 200px", maxWidth: 280 }}>
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="파츠 검색 (예: RK-2, Shift, MOE...)"
                  value={partsQuery}
                  onChange={(e) => setPartsQuery(e.target.value)}
                />
                {partsQuery && (
                  <button type="button" className="search-clear-btn" onClick={() => setPartsQuery("")}>
                    <X size={13} />
                  </button>
                )}
              </div>

              <select
                className="economy-select"
                aria-label="특정 총기 호환 필터"
                value={partsGunFilter}
                onChange={(e) => setPartsGunFilter(e.target.value)}
              >
                <option value="all">전체 총기 파츠</option>
                {arsenal.guns.map((g) => (
                  <option key={g.id} value={g.id}>
                    호환: {g.nameKo} ({g.caliberLabel})
                  </option>
                ))}
              </select>

              <div className="filter-pill-group">
                {(
                  [
                    ["recoil", "반동 최강"],
                    ["ergo", "에르고 최강"],
                    ["balanced", "밸런스"],
                    ["value", "가성비"],
                  ] as [PartsEvalMode, string][]
                ).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    className={`toggle-pill ${partsEvalMode === m ? "active" : ""}`}
                    onClick={() => setPartsEvalMode(m)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="arsenal-table-wrap">
              {partsCat === "muzzle_combo" ? (
                <table className="arsenal-table">
                  <thead>
                    <tr>
                      <th>순위</th>
                      <th>2단 콤보 (소염기/어댑터 + 소음기)</th>
                      <th>합산 반동 보정</th>
                      <th>합산 에르고</th>
                      <th>무게</th>
                      <th>합산 구매가</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedCombos.slice(0, 80).map((c, idx) => (
                      <tr
                        key={c.id}
                        className="arsenal-clickable-row"
                        title="클릭하여 콤보 파츠 상세 및 큰 이미지 보기"
                        onClick={() => onOpenItemDetail?.(c.silencer.id)}
                      >
                        <td>
                          <span className={`bis-rank rank-${idx < 3 ? idx + 1 : "n"}`}>
                            {idx < 3 ? `BiS #${idx + 1}` : `#${idx + 1}`}
                          </span>
                        </td>
                        <td>
                          <div className="arsenal-item-cell">
                            <button
                              type="button"
                              className="item-inline-trigger"
                              title={`${c.baseMuzzle.nameKo} 상세 보기`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenItemDetail?.(c.baseMuzzle.id);
                              }}
                            >
                              <img src={c.baseMuzzle.iconLink} alt="" loading="lazy" />
                              <span className="arsenal-item-name">{c.baseMuzzle.shortNameKo}</span>
                            </button>
                            <span style={{ color: "var(--text-2)" }}>+</span>
                            <button
                              type="button"
                              className="item-inline-trigger"
                              title={`${c.silencer.nameKo} 상세 보기`}
                              onClick={(e) => {
                                e.stopPropagation();
                                onOpenItemDetail?.(c.silencer.id);
                              }}
                            >
                              <img src={c.silencer.iconLink} alt="" loading="lazy" />
                              <span className="arsenal-item-name">{c.silencer.shortNameKo}</span>
                            </button>
                          </div>
                        </td>
                        <td className="mono bold rec-col">
                          {(c.combinedRecoilModifier * 100).toFixed(1)}%
                        </td>
                        <td className={`mono bold ${c.combinedErgonomics >= 0 ? "ergo-pos-text" : "ergo-neg-text"}`}>
                          {c.combinedErgonomics >= 0 ? `+${c.combinedErgonomics}` : c.combinedErgonomics}
                        </td>
                        <td className="mono">{c.combinedWeight.toFixed(2)} kg</td>
                        <td className="mono price-col">
                          {c.totalBuy > 0 ? formatRub(c.totalBuy) : "-"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <table className="arsenal-table">
                  <thead>
                    <tr>
                      <th>순위</th>
                      <th>파츠</th>
                      <th>반동 보정</th>
                      <th>에르고</th>
                      <th>무게</th>
                      <th>부가 스탯</th>
                      <th>구매가</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rankedParts.slice(0, 100).map((m, idx) => (
                      <tr
                        key={m.id}
                        className="arsenal-clickable-row"
                        title="클릭하여 파츠 상세 및 큰 이미지 보기"
                        onClick={() => onOpenItemDetail?.(m.id)}
                      >
                        <td>
                          <span className={`bis-rank rank-${idx < 3 ? idx + 1 : "n"}`}>
                            {idx < 3 ? `BiS #${idx + 1}` : `#${idx + 1}`}
                          </span>
                        </td>
                        <td>
                          <div className="arsenal-item-cell">
                            <img src={m.iconLink} alt="" loading="lazy" />
                            <div>
                              <div className="arsenal-item-name">{m.nameKo}</div>
                              <div className="arsenal-item-sub">{m.shortNameEn}</div>
                            </div>
                          </div>
                        </td>
                        <td className="mono bold rec-col">
                          {m.recoilModifier !== 0
                            ? `${(m.recoilModifier * 100).toFixed(1)}%`
                            : "0%"}
                        </td>
                        <td className={`mono bold ${m.ergonomics > 0 ? "ergo-pos-text" : m.ergonomics < 0 ? "ergo-neg-text" : ""}`}>
                          {m.ergonomics > 0 ? `+${m.ergonomics}` : m.ergonomics}
                        </td>
                        <td className="mono">{m.weight.toFixed(2)} kg</td>
                        <td className="mono sub-col">
                          {[
                            m.capacity ? `${m.capacity}발` : null,
                            m.accuracyModifier !== 0
                              ? `명중 ${m.accuracyModifier > 0 ? "+" : ""}${Math.round(m.accuracyModifier * 100)}%`
                              : null,
                            m.zoomLevels ? `${m.zoomLevels.join("/")}x` : null,
                            m.slots.length > 0 ? `하위 슬롯 ${m.slots.length}` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "-"}
                        </td>
                        <td className="mono price-col">{formatBuyBadge(m.buyInfo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </>
        ) : (
          <div className="sim-layout">
            {/* Left: Gun selector */}
            <aside className="sim-gun-sidebar">
              <div className="search-input-wrap">
                <Search size={14} className="search-input-icon" />
                <input
                  type="text"
                  className="search-input"
                  style={{ height: 34, fontSize: 12.5 }}
                  placeholder="총기 검색 (M4A1, AK-74N...)"
                  value={gunSearch}
                  onChange={(e) => setGunSearch(e.target.value)}
                />
              </div>

              <div className="sim-class-chips">
                {GUN_CLASS_FILTERS.map((cf) => (
                  <button
                    key={cf.key}
                    type="button"
                    className={`toggle-pill ${gunClassFilter === cf.key ? "active" : ""}`}
                    style={{ fontSize: 11, padding: "2px 7px" }}
                    onClick={() => setGunClassFilter(cf.key)}
                  >
                    {cf.labelKo}
                  </button>
                ))}
              </div>

              <div className="sim-gun-list">
                {filteredGuns.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className={`sim-gun-item ${g.id === selectedGunId ? "active" : ""}`}
                    onClick={() => setSelectedGunId(g.id)}
                  >
                    <img src={g.iconLink} alt="" loading="lazy" />
                    <div className="sim-gun-item-text">
                      <strong>{g.shortNameKo || g.nameKo}</strong>
                      <small>
                        {g.gunClassLabelKo} · {g.caliberLabel} · {g.fireRate}RPM
                      </small>
                    </div>
                  </button>
                ))}
              </div>
            </aside>

            {/* Right: Optimizer controls + comparison + interactive slot tree */}
            <section className="sim-main-panel">
              {selectedGun && activeBuild && presetComparison ? (
                <>
                  <div className="sim-gun-header">
                    <div
                      className="sim-gun-title-row clickable"
                      role="button"
                      tabIndex={0}
                      title="총기 상세 및 큰 이미지 보기"
                      onClick={() => onOpenItemDetail?.(selectedGun.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          onOpenItemDetail?.(selectedGun.id);
                        }
                      }}
                    >
                      <img src={selectedGun.iconLink} alt="" className="sim-gun-hero-img" />
                      <div>
                        <h2 style={{ margin: 0, fontSize: 17 }}>{selectedGun.nameKo}</h2>
                        <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                          {selectedGun.gunClassLabelKo} · {selectedGun.caliberLabel} · 연사력{" "}
                          {selectedGun.fireRate} RPM · 유효사거리 {selectedGun.effectiveDistance}m
                          {" · "}기본 스톡: 수직{" "}
                          <strong>{selectedGun.defaultStats.recoilVertical}</strong> / 에르고{" "}
                          <strong>{selectedGun.defaultStats.ergonomics}</strong>
                        </div>
                      </div>
                    </div>

                    <div className="sim-status-badges">
                      {activeBuild.conflicts.length === 0 ? (
                        <span className="sim-badge ok">
                          <CheckCircle2 size={12} /> 충돌 없음
                        </span>
                      ) : (
                        <span className="sim-badge warn">
                          <AlertTriangle size={12} /> 충돌 {activeBuild.conflicts.length}건
                        </span>
                      )}
                      {activeBuild.fallbackRequiredCount > 0 && (
                        <span className="sim-badge warn">
                          필수 파츠 {activeBuild.fallbackRequiredCount}개 스톡 폴백
                        </span>
                      )}
                      <span className="sim-badge muted">탐색 {activeBuild.solveTimeMs}ms</span>
                    </div>
                  </div>

                  {/* Optimization Controls */}
                  <div className="sim-controls-card">
                    <div className="sim-controls-row">
                      <div className="filter-pill-group">
                        {(
                          [
                            ["recoil", "최소 반동"],
                            ["balanced", "밸런스"],
                            ["ergo", "최대 에르고"],
                            ["budget", "가성비"],
                          ] as [OptimizeGoal, string][]
                        ).map(([gKey, label]) => (
                          <button
                            key={gKey}
                            type="button"
                            className={`toggle-pill ${goal === gKey ? "active" : ""}`}
                            onClick={() => setGoal(gKey)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      {goal === "balanced" && (
                        <label className="sim-weight-slider">
                          <Sliders size={12} />
                          <span>반동 비중 {recoilWeight}%</span>
                          <input
                            type="range"
                            min={10}
                            max={90}
                            value={recoilWeight}
                            onChange={(e) => setRecoilWeight(Number(e.target.value))}
                          />
                        </label>
                      )}

                      {Object.keys(pinnedSlots).length > 0 && (
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => setPinnedSlots({})}
                        >
                          <RotateCcw size={12} />
                          <span>최적안으로 복원</span>
                        </button>
                      )}
                    </div>

                    <div className="sim-toggles-row">
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={requireSilencer}
                          onChange={(e) => setRequireSilencer(e.target.checked)}
                        />
                        <span>소음기 필수</span>
                      </label>
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={includeIronSights}
                          onChange={(e) => setIncludeIronSights(e.target.checked)}
                        />
                        <span>기계식 가늠자(+Ergo)</span>
                      </label>
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={includeOptics}
                          onChange={(e) => setIncludeOptics(e.target.checked)}
                        />
                        <span>조준경 포함</span>
                      </label>
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={includeMagazine}
                          onChange={(e) => setIncludeMagazine(e.target.checked)}
                        />
                        <span>탄창 포함</span>
                      </label>
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={includeTactical}
                          onChange={(e) => setIncludeTactical(e.target.checked)}
                        />
                        <span>전술장비 포함</span>
                      </label>
                      <label className="economy-inline-check">
                        <input
                          type="checkbox"
                          checked={onlyPurchasable}
                          onChange={(e) => setOnlyPurchasable(e.target.checked)}
                        />
                        <span>구매 가능 파츠만</span>
                      </label>
                    </div>
                  </div>

                  {/* 3-Preset Comparison Cards */}
                  <div className="sim-compare-grid">
                    {(
                      [
                        ["recoil", "최소 반동 (Meta Recoil)", presetComparison.recoil],
                        ["balanced", "밸런스 (Balanced)", presetComparison.balanced],
                        ["ergo", "최대 에르고 (Snap Ergo)", presetComparison.ergo],
                      ] as [OptimizeGoal, string, typeof presetComparison.recoil][]
                    ).map(([pKey, title, build]) => (
                      <button
                        key={pKey}
                        type="button"
                        className={`sim-compare-card ${goal === pKey ? "active" : ""}`}
                        onClick={() => {
                          setGoal(pKey);
                          setPinnedSlots({});
                        }}
                      >
                        <div className="sim-compare-title">
                          <Sparkles size={12} />
                          <span>{title}</span>
                        </div>
                        <div className="sim-compare-nums">
                          <span>
                            수직 <strong>{build.recoilVertical}</strong>
                          </span>
                          <span>
                            수평 <strong>{build.recoilHorizontal}</strong>
                          </span>
                          <span>
                            에르고 <strong>{build.ergonomics}</strong>
                          </span>
                        </div>
                        <div className="sim-compare-cost">
                          파츠 비용 {formatRub(build.totalModsCost)}
                          {build.hasSilencer ? " · 소음기" : ""}
                        </div>
                      </button>
                    ))}
                  </div>

                  {/* Active Build KPI Summary */}
                  {activeBuild.conflicts.length > 0 && (
                    <div className="economy-banner error">
                      <AlertTriangle size={15} />
                      <span>
                        호환성 충돌 감지:{" "}
                        {activeBuild.conflicts
                          .map((c) => `${c.aNameKo} ↔ ${c.bNameKo}`)
                          .join(" · ")}
                      </span>
                    </div>
                  )}
                  <div className="sim-kpi-strip">
                    <div className="sim-kpi-box">
                      <span className="metric-k">수직 반동</span>
                      <strong className="sim-kpi-val">
                        {selectedGun.defaultStats.recoilVertical} → {activeBuild.recoilVertical}
                      </strong>
                      <small className="pos">
                        {selectedGun.defaultStats.recoilVertical > 0
                          ? `${Math.round(((activeBuild.recoilVertical - selectedGun.defaultStats.recoilVertical) / selectedGun.defaultStats.recoilVertical) * 100)}%`
                          : "-"}
                      </small>
                    </div>
                    <div className="sim-kpi-box">
                      <span className="metric-k">수평 반동</span>
                      <strong className="sim-kpi-val">
                        {selectedGun.defaultStats.recoilHorizontal} → {activeBuild.recoilHorizontal}
                      </strong>
                      <small className="pos">
                        총 보정 {(activeBuild.recoilModSum * 100).toFixed(1)}%
                      </small>
                    </div>
                    <div className="sim-kpi-box">
                      <span className="metric-k">에르고 (Ergo)</span>
                      <strong className="sim-kpi-val">
                        {selectedGun.defaultStats.ergonomics} → {activeBuild.ergonomics}
                      </strong>
                      <small className={activeBuild.ergonomics >= selectedGun.defaultStats.ergonomics ? "pos" : "neg"}>
                        {activeBuild.ergonomics >= selectedGun.defaultStats.ergonomics ? "+" : ""}
                        {Math.round((activeBuild.ergonomics - selectedGun.defaultStats.ergonomics) * 10) / 10}
                      </small>
                    </div>
                    <div className="sim-kpi-box">
                      <span className="metric-k">총 중량</span>
                      <strong className="sim-kpi-val">{activeBuild.weight.toFixed(2)} kg</strong>
                      <small>파츠 {activeBuild.flatMods.length}개</small>
                    </div>
                    <div className="sim-kpi-box">
                      <span className="metric-k">예상 파츠 비용</span>
                      <strong className="sim-kpi-val">{formatRub(activeBuild.totalModsCost)}</strong>
                      <small>
                        {activeBuild.unpricedCount > 0
                          ? `미가격 ${activeBuild.unpricedCount}개 제외`
                          : "전체 가격 반영"}
                      </small>
                    </div>
                  </div>

                  {/* Interactive Mounted Slot Tree */}
                  <div className="sim-tree-card">
                    <div className="settings-section-label">
                      장착 파츠 트리 (드롭다운으로 개별 교체 시 실시간 재계산)
                    </div>
                    <div className="sim-tree-list">
                      {activeBuild.nodes.length > 0 ? (
                        renderSlotNodes(activeBuild.nodes)
                      ) : (
                        <div className="economy-empty">
                          이 총기에 장착 가능한 파츠 조합을 찾지 못했습니다.
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="economy-empty">좌측 목록에서 총기를 선택하세요.</div>
              )}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
