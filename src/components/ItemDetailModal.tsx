import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Coins,
  ExternalLink,
  Home,
  Package,
  Shield,
  ShoppingCart,
  TrendingUp,
  Wrench,
  X,
  ZoomIn,
} from "lucide-react";
import type {
  FleaMarketSnapshot,
  ItemBrief,
  MarketGameMode,
  NeededItemMeta,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import {
  MOD_CATEGORY_LABELS,
  type AmmoEntry,
  type ArsenalDataset,
} from "../lib/arsenalData";
import { slotDisplayKo } from "../lib/weaponOptimizer";
import { evaluateMarketActivity } from "../lib/economyData";
import {
  evaluateSellStrategy,
  formatRelativeTimeKo,
  formatRub,
  getCachedRawMarketBundle,
} from "../lib/fleaMarket";
import {
  formatCurrencyCount,
  type AggregatedNeededItem,
} from "../lib/neededItems";

interface ItemDetailModalProps {
  itemId: string | null;
  marketMode: MarketGameMode;
  snapshot: FleaMarketSnapshot | null;
  arsenal: ArsenalDataset | null;
  hasIntelCenterLv3: boolean;
  tradersById: Record<string, TraderInfo>;
  tasksById: Record<string, TarkovTask>;
  neededItemsById: Record<string, NeededItemMeta>;
  itemsLookupById: Record<string, ItemBrief>;
  neededAggById: Record<string, AggregatedNeededItem>;
  canGoBack: boolean;
  onGoBack: () => void;
  onClose: () => void;
  onOpenItemDetail: (nextItemId: string) => void;
  onOpenQuestDetail: (taskId: string) => void;
  onCompleteQuest?: (taskId: string) => void;
  onSetHideoutLevel?: (stationId: string, level: number) => void;
}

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

function formatPct(val: number): string {
  const pct = Math.round(val * 1000) / 10;
  return `${pct > 0 ? "+" : ""}${pct}%`;
}

function asPropNum(props: Record<string, unknown>, key: string): number | null {
  const v = props[key];
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export function ItemDetailModal({
  itemId,
  marketMode,
  snapshot,
  arsenal,
  hasIntelCenterLv3,
  tradersById,
  tasksById,
  neededItemsById,
  itemsLookupById,
  neededAggById,
  canGoBack,
  onGoBack,
  onClose,
  onOpenItemDetail,
  onOpenQuestDetail,
  onCompleteQuest,
  onSetHideoutLevel,
}: ItemDetailModalProps) {
  const [imgIdx, setImgIdx] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    setImgIdx(0);
    setZoomOpen(false);
  }, [itemId]);

  useEffect(() => {
    if (!itemId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (zoomOpen) {
          setZoomOpen(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [itemId, zoomOpen, onClose]);

  const detail = useMemo(() => {
    if (!itemId) return null;
    const marketItem = snapshot?.itemsById[itemId] ?? null;
    const ammo = arsenal?.ammosById[itemId] ?? null;
    const mod = arsenal?.modsById[itemId] ?? null;
    const gun = arsenal?.gunsById[itemId] ?? null;
    const rawBundle = getCachedRawMarketBundle(marketMode);
    const rawItem = rawBundle?.rawItems[itemId] ?? null;
    const neededMeta = neededItemsById[itemId] ?? null;
    const brief = itemsLookupById[itemId] ?? null;
    const needed = neededAggById[itemId] ?? null;

    const nameKo =
      marketItem?.nameKo ||
      ammo?.nameKo ||
      mod?.nameKo ||
      gun?.nameKo ||
      neededMeta?.nameKo ||
      brief?.nameKo ||
      itemId;
    const nameEn =
      marketItem?.nameEn ||
      ammo?.nameEn ||
      mod?.nameEn ||
      gun?.nameEn ||
      neededMeta?.nameEn ||
      brief?.nameEn ||
      "";
    const wikiLink =
      marketItem?.wikiLink ||
      ammo?.wikiLink ||
      mod?.wikiLink ||
      gun?.wikiLink ||
      neededMeta?.wikiLink ||
      brief?.wikiLink ||
      null;
    const descriptionKo =
      marketItem?.descriptionKo ||
      ammo?.descriptionKo ||
      mod?.descriptionKo ||
      gun?.descriptionKo ||
      (typeof rawItem?.description === "string" && rawBundle
        ? rawBundle.ko[rawItem.description] || rawBundle.en[rawItem.description] || ""
        : "");

    const rawCandidates = [
      marketItem?.inspectImageLink || ammo?.inspectImageLink || mod?.inspectImageLink || gun?.inspectImageLink || rawItem?.inspectImageLink,
      marketItem?.image512pxLink || ammo?.image512pxLink || mod?.image512pxLink || gun?.image512pxLink || rawItem?.image512pxLink,
      `https://assets.tarkov.dev/${itemId}-image.webp`,
      `https://assets.tarkov.dev/${itemId}-512.webp`,
      marketItem?.baseImageLink || rawItem?.baseImageLink || brief?.baseImageLink,
      neededMeta?.localIconPath
        ? neededMeta.localIconPath.startsWith("/")
          ? neededMeta.localIconPath
          : `/${neededMeta.localIconPath}`
        : null,
      marketItem?.iconLink || ammo?.iconLink || mod?.iconLink || gun?.iconLink || neededMeta?.iconLink || brief?.iconLink,
    ];
    const imageCandidates: string[] = [];
    for (const url of rawCandidates) {
      if (url && !imageCandidates.includes(url)) imageCandidates.push(url);
    }

    const width = marketItem?.width ?? (typeof rawItem?.width === "number" ? rawItem.width : null);
    const height = marketItem?.height ?? (typeof rawItem?.height === "number" ? rawItem.height : null);
    const weight =
      marketItem?.weight ||
      ammo?.weight ||
      mod?.weight ||
      gun?.weight ||
      (typeof rawItem?.weight === "number" ? rawItem.weight : 0);
    const basePrice = marketItem?.basePrice ?? mod?.basePrice ?? (typeof rawItem?.basePrice === "number" ? rawItem.basePrice : 0);
    const isNoFlea = Boolean(
      marketItem?.isNoFlea ??
        ammo?.isNoFlea ??
        mod?.isNoFlea ??
        gun?.isNoFlea ??
        rawItem?.types?.includes("noFlea"),
    );

    const lowEval =
      marketItem && snapshot
        ? evaluateSellStrategy(marketItem, snapshot, hasIntelCenterLv3, "lastLow")
        : null;
    const avgEval =
      marketItem && snapshot
        ? evaluateSellStrategy(marketItem, snapshot, hasIntelCenterLv3, "avg24h")
        : null;
    const activity = marketItem ? evaluateMarketActivity(marketItem) : null;

    const compatibleAmmos: AmmoEntry[] =
      gun && arsenal
        ? gun.allowedAmmo
            .map((id) => arsenal.ammosById[id])
            .filter((a): a is AmmoEntry => Boolean(a))
            .sort((a, b) => b.penetrationPower - a.penetrationPower)
            .slice(0, 8)
        : [];

    const generalProps: { label: string; value: string }[] = [];
    if (!ammo && !mod && !gun && rawItem?.properties) {
      const p = rawItem.properties;
      const armorCls = asPropNum(p, "class");
      if (armorCls !== null && armorCls > 0) generalProps.push({ label: "방탄 등급", value: `Class ${armorCls}` });
      const dur = asPropNum(p, "durability");
      if (dur !== null && dur > 0) generalProps.push({ label: "내구도", value: `${dur}` });
      const spd = asPropNum(p, "speedPenalty");
      if (spd !== null && spd !== 0) generalProps.push({ label: "이동속도", value: formatPct(spd) });
      const turn = asPropNum(p, "turnPenalty");
      if (turn !== null && turn !== 0) generalProps.push({ label: "선회속도", value: formatPct(turn) });
      const ergoP = asPropNum(p, "ergoPenalty");
      if (ergoP !== null && ergoP !== 0) generalProps.push({ label: "에르고", value: `${ergoP > 0 ? "+" : ""}${ergoP}` });
      const uses = asPropNum(p, "uses");
      if (uses !== null && uses > 0) generalProps.push({ label: "사용 횟수", value: `${uses}회` });
      const cap = asPropNum(p, "capacity");
      if (cap !== null && cap > 0) generalProps.push({ label: "내부 용량", value: `${cap}칸` });
      const energy = asPropNum(p, "energy");
      if (energy !== null && energy !== 0) generalProps.push({ label: "에너지", value: `${energy > 0 ? "+" : ""}${energy}` });
      const hydration = asPropNum(p, "hydration");
      if (hydration !== null && hydration !== 0) generalProps.push({ label: "수분", value: `${hydration > 0 ? "+" : ""}${hydration}` });
      const hp = asPropNum(p, "hitpoints");
      if (hp !== null && hp > 0) generalProps.push({ label: "회복량", value: `${hp}` });
      const useTime = asPropNum(p, "useTime");
      if (useTime !== null && useTime > 0) generalProps.push({ label: "사용 시간", value: `${useTime}초` });
    }

    const resolveItemName = (id: string) =>
      arsenal?.modsById[id]?.shortNameKo ||
      arsenal?.modsById[id]?.nameKo ||
      snapshot?.itemsById[id]?.shortNameKo ||
      snapshot?.itemsById[id]?.nameKo ||
      itemsLookupById[id]?.nameKo ||
      id.slice(-6);

    return {
      marketItem,
      ammo,
      mod,
      gun,
      needed,
      nameKo,
      nameEn,
      wikiLink,
      descriptionKo,
      imageCandidates,
      width,
      height,
      weight,
      basePrice,
      isNoFlea,
      lowEval,
      avgEval,
      activity,
      compatibleAmmos,
      generalProps,
      resolveItemName,
    };
  }, [
    itemId,
    marketMode,
    snapshot,
    arsenal,
    hasIntelCenterLv3,
    neededItemsById,
    itemsLookupById,
    neededAggById,
  ]);

  if (!itemId || !detail) return null;

  const currentSrc = detail.imageCandidates[imgIdx] ?? "";
  const handleImgError = () => {
    if (imgIdx + 1 < detail.imageCandidates.length) {
      setImgIdx((i) => i + 1);
    }
  };

  return (
    <>
      <div
        className="modal-backdrop item-detail-backdrop"
        onClick={onClose}
        role="dialog"
        aria-modal="true"
        aria-label={detail.nameKo}
      >
        <div
          className="modal-panel item-detail-modal"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="breakdown-header">
            <div className="breakdown-title-wrap" style={{ alignItems: "flex-start" }}>
              {canGoBack && (
                <button
                  type="button"
                  className="icon-btn-sm"
                  onClick={onGoBack}
                  aria-label="이전 아이템으로"
                  title="이전 아이템으로"
                  style={{ marginTop: 2 }}
                >
                  <ArrowLeft size={15} />
                </button>
              )}
              <div>
                <h2 style={{ margin: 0, fontSize: 17 }}>{detail.nameKo}</h2>
                {detail.nameEn && detail.nameEn !== detail.nameKo && (
                  <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                    {detail.nameEn}
                  </div>
                )}
                <div className="breakdown-badges">
                  <span className={`nav-sub-pill mode-${marketMode}`}>
                    {marketMode === "pve" ? "PVE" : "PVP"}
                  </span>
                  {detail.ammo && <span className="economy-badge fir">탄약 · {detail.ammo.caliberLabel}</span>}
                  {detail.mod && (
                    <span className="economy-badge fir">
                      파츠 · {MOD_CATEGORY_LABELS[detail.mod.categoryKey]}
                    </span>
                  )}
                  {detail.gun && (
                    <span className="economy-badge fir">
                      총기 · {detail.gun.gunClassLabelKo}
                    </span>
                  )}
                  {detail.width && detail.height && (
                    <span className="breakdown-sub-chip">
                      {detail.width}×{detail.height} ({detail.width * detail.height}칸)
                    </span>
                  )}
                  {detail.weight > 0 && (
                    <span className="breakdown-sub-chip">{detail.weight.toFixed(2)} kg</span>
                  )}
                  {detail.basePrice > 0 && (
                    <span className="breakdown-sub-chip">기준가 {formatRub(detail.basePrice)}</span>
                  )}
                  {detail.isNoFlea ? (
                    <span className="economy-badge warn">플리 거래 불가</span>
                  ) : (
                    detail.marketItem?.minLevelForFlea !== null &&
                    detail.marketItem?.minLevelForFlea !== undefined && (
                      <span className="breakdown-sub-chip">
                        플리 Lv.{detail.marketItem.minLevelForFlea}
                      </span>
                    )
                  )}
                  {detail.wikiLink && (
                    <a
                      href={detail.wikiLink}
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
              onClick={onClose}
              aria-label="아이템 상세 닫기"
            >
              <X size={16} />
            </button>
          </div>

          <div className="breakdown-body">
            {/* Large Hero Image Showcase */}
            <div className="item-detail-hero">
              {currentSrc ? (
                <>
                  <img
                    src={currentSrc}
                    alt={detail.nameKo}
                    className="item-detail-hero-img"
                    onError={handleImgError}
                    onClick={() => setZoomOpen(true)}
                  />
                  <button
                    type="button"
                    className="item-detail-zoom-btn"
                    onClick={() => setZoomOpen(true)}
                  >
                    <ZoomIn size={13} />
                    <span>원본 크게 보기</span>
                  </button>
                </>
              ) : (
                <Package size={44} color="var(--text-2)" />
              )}
            </div>

            {/* Description */}
            {detail.descriptionKo && (
              <div className="item-detail-desc">{detail.descriptionKo}</div>
            )}

            {/* 1. Ammo Specs */}
            {detail.ammo && (
              <div className="breakdown-section">
                <div className="breakdown-section-title">
                  <Shield size={14} color="var(--accent-bright)" />
                  <span>탄약 탄도 스펙 &amp; 방탄 관통 매트릭스</span>
                </div>
                <div className="item-spec-grid">
                  <div className="item-spec-cell">
                    <span>구경</span>
                    <strong>{detail.ammo.caliberLabel}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>피해량</span>
                    <strong>
                      {detail.ammo.projectileCount > 1
                        ? `${detail.ammo.damage}×${detail.ammo.projectileCount} (${detail.ammo.totalDamage})`
                        : detail.ammo.damage}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>관통력</span>
                    <strong style={{ color: "#fde047" }}>{detail.ammo.penetrationPower}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>방탄 피해</span>
                    <strong>{detail.ammo.armorDamage}%</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>탄속</span>
                    <strong>{detail.ammo.initialSpeed} m/s</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>파편화 / 도탄</span>
                    <strong>
                      {Math.round(detail.ammo.fragmentationChance * 100)}% /{" "}
                      {Math.round(detail.ammo.ricochetChance * 100)}%
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>반동 보정</span>
                    <strong>{formatPct(detail.ammo.recoilModifier)}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>명중 보정</span>
                    <strong>{formatPct(detail.ammo.accuracyModifier)}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>중출혈 / 경출혈</span>
                    <strong>
                      {formatPct(detail.ammo.heavyBleedModifier)} /{" "}
                      {formatPct(detail.ammo.lightBleedModifier)}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>예광 / 열 / 내구도</span>
                    <strong>
                      {detail.ammo.tracer ? `예광(${detail.ammo.tracerColor || "on"})` : "없음"} ·{" "}
                      {detail.ammo.heatFactor.toFixed(2)}× /{" "}
                      {detail.ammo.durabilityBurnFactor.toFixed(2)}×
                    </strong>
                  </div>
                </div>
                <div className="item-armor-pen-row">
                  {detail.ammo.armorRatings.map((rating, idx) => (
                    <div key={idx} className="item-armor-pen-box">
                      <small>{idx + 1}클</small>
                      <span className={`pen-cell pen-${rating}`}>{rating}</span>
                      <small>{penRatingText(rating)}</small>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. Weapon Mod Specs */}
            {detail.mod && (
              <div className="breakdown-section">
                <div className="breakdown-section-title">
                  <Wrench size={14} color="#7dd3fc" />
                  <span>파츠 상세 스펙</span>
                </div>
                <div className="item-spec-grid">
                  <div className="item-spec-cell">
                    <span>분류</span>
                    <strong>{MOD_CATEGORY_LABELS[detail.mod.categoryKey]}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>반동 보정</span>
                    <strong style={{ color: detail.mod.recoilModifier < 0 ? "#7dd3fc" : undefined }}>
                      {formatPct(detail.mod.recoilModifier)}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>에르고노믹스</span>
                    <strong
                      style={{
                        color:
                          detail.mod.ergonomics > 0
                            ? "#86efac"
                            : detail.mod.ergonomics < 0
                              ? "#fca5a5"
                              : undefined,
                      }}
                    >
                      {detail.mod.ergonomics > 0 ? `+${detail.mod.ergonomics}` : detail.mod.ergonomics}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>명중 보정</span>
                    <strong>{formatPct(detail.mod.accuracyModifier)}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>무게</span>
                    <strong>{detail.mod.weight.toFixed(2)} kg</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>열 / 냉각 / 내구도</span>
                    <strong>
                      {detail.mod.heatFactor.toFixed(2)}× / {detail.mod.coolingFactor.toFixed(2)}× /{" "}
                      {detail.mod.durabilityBurnFactor.toFixed(2)}×
                    </strong>
                  </div>
                  {detail.mod.capacity !== null && (
                    <div className="item-spec-cell">
                      <span>탄창 용량</span>
                      <strong>{detail.mod.capacity}발</strong>
                    </div>
                  )}
                  {detail.mod.zoomLevels && (
                    <div className="item-spec-cell">
                      <span>배율</span>
                      <strong>{detail.mod.zoomLevels.join(" / ")}x</strong>
                    </div>
                  )}
                </div>

                {detail.mod.slots.length > 0 && (
                  <div className="item-sub-group">
                    <div className="item-sub-label">하위 장착 슬롯 ({detail.mod.slots.length})</div>
                    <div className="item-link-chips">
                      {detail.mod.slots.map((s) => (
                        <span key={s.id || s.nameId} className="economy-badge muted">
                          {slotDisplayKo(s)} · {s.allowedItems.length}종
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {detail.mod.conflictingItems.length > 0 && (
                  <div className="item-sub-group">
                    <div className="item-sub-label">
                      호환 충돌 파츠 ({detail.mod.conflictingItems.length})
                    </div>
                    <div className="item-link-chips">
                      {detail.mod.conflictingItems.slice(0, 10).map((cid) => (
                        <button
                          key={cid}
                          type="button"
                          className="item-link-chip warn"
                          onClick={() => onOpenItemDetail(cid)}
                        >
                          {detail.resolveItemName(cid)}
                        </button>
                      ))}
                      {detail.mod.conflictingItems.length > 10 && (
                        <span className="economy-badge muted">
                          +{detail.mod.conflictingItems.length - 10}개 더
                        </span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 3. Gun Specs */}
            {detail.gun && (
              <div className="breakdown-section">
                <div className="breakdown-section-title">
                  <Wrench size={14} color="var(--accent-bright)" />
                  <span>총기 기본 / 스톡 스펙</span>
                </div>
                <div className="item-spec-grid">
                  <div className="item-spec-cell">
                    <span>분류 / 구경</span>
                    <strong>
                      {detail.gun.gunClassLabelKo} · {detail.gun.caliberLabel}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>연사력</span>
                    <strong>{detail.gun.fireRate} RPM</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>유효 사거리</span>
                    <strong>{detail.gun.effectiveDistance} m</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>발사 모드</span>
                    <strong>
                      {detail.gun.fireModes.length > 0 ? detail.gun.fireModes.join(" / ") : "-"}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>스톡 반동 (수직/수평)</span>
                    <strong>
                      {detail.gun.defaultStats.recoilVertical} /{" "}
                      {detail.gun.defaultStats.recoilHorizontal}
                    </strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>스톡 에르고</span>
                    <strong>{detail.gun.defaultStats.ergonomics}</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>기본 리시버 무게</span>
                    <strong>{detail.gun.weight.toFixed(2)} kg</strong>
                  </div>
                  <div className="item-spec-cell">
                    <span>기본 장착 슬롯</span>
                    <strong>{detail.gun.slots.length}개</strong>
                  </div>
                </div>

                {detail.compatibleAmmos.length > 0 && (
                  <div className="item-sub-group">
                    <div className="item-sub-label">추천 호환 탄약 (관통력 상위)</div>
                    <div className="item-link-chips">
                      {detail.compatibleAmmos.map((a) => (
                        <button
                          key={a.id}
                          type="button"
                          className="item-link-chip"
                          onClick={() => onOpenItemDetail(a.id)}
                        >
                          {a.shortNameKo || a.nameKo} (관통 {a.penetrationPower})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* 4. General Equipment / Consumable Properties */}
            {detail.generalProps.length > 0 && (
              <div className="breakdown-section">
                <div className="breakdown-section-title">
                  <Package size={14} color="var(--shared)" />
                  <span>아이템 속성</span>
                </div>
                <div className="item-spec-grid">
                  {detail.generalProps.map((gp) => (
                    <div key={gp.label} className="item-spec-cell">
                      <span>{gp.label}</span>
                      <strong>{gp.value}</strong>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Live Market & Trader Pricing Grid */}
            {detail.marketItem && snapshot && detail.lowEval && detail.avgEval && (
              <div className="market-compare-grid">
                <div className="market-compare-card">
                  <div className="breakdown-section-title" style={{ justifyContent: "space-between" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <TrendingUp size={14} color="var(--accent-bright)" />
                      플리마켓 시세
                    </span>
                    {detail.activity && !detail.marketItem.isNoFlea && (
                      <span className={`activity-pill ${detail.activity.tier}`}>
                        {detail.activity.labelKo} · 매물 {detail.activity.offerCount}
                      </span>
                    )}
                  </div>
                  {detail.marketItem.isNoFlea ||
                  (!detail.marketItem.lastLowPrice && !detail.marketItem.avg24hPrice) ? (
                    <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>
                      플리마켓 등록 불가 또는 최근 시세 없음
                    </div>
                  ) : (
                    <div className="market-detail-rows">
                      <div className="market-detail-line">
                        <span>최신 최저가</span>
                        <strong>
                          {detail.marketItem.lastLowPrice
                            ? formatRub(detail.marketItem.lastLowPrice)
                            : "-"}
                        </strong>
                      </div>
                      <div className="market-detail-line">
                        <span>수수료 ({hasIntelCenterLv3 ? "-30% 적용" : "기본"})</span>
                        <span style={{ color: "#fca5a5" }}>-{formatRub(detail.lowEval.fleaFee)}</span>
                      </div>
                      <div className="market-detail-line highlight">
                        <span>플리 실수령</span>
                        <strong style={{ color: "var(--pmc)" }}>
                          {formatRub(detail.lowEval.fleaNet)}
                        </strong>
                      </div>
                      <div className="market-detail-line">
                        <span>24h 평균 (실수령)</span>
                        <span>
                          {detail.marketItem.avg24hPrice
                            ? `${formatRub(detail.marketItem.avg24hPrice)} (${formatRub(detail.avgEval.fleaNet)})`
                            : "-"}
                        </span>
                      </div>
                      {(detail.marketItem.low24hPrice || detail.marketItem.high24hPrice) && (
                        <div className="market-detail-line">
                          <span>24h 최저 ~ 최고</span>
                          <span>
                            {detail.marketItem.low24hPrice
                              ? formatRub(detail.marketItem.low24hPrice)
                              : "-"}{" "}
                            ~{" "}
                            {detail.marketItem.high24hPrice
                              ? formatRub(detail.marketItem.high24hPrice)
                              : "-"}
                          </span>
                        </div>
                      )}
                      {detail.marketItem.lastScan && (
                        <div className="market-detail-line">
                          <span>최종 스캔</span>
                          <span>{formatRelativeTimeKo(detail.marketItem.lastScan)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="market-compare-card">
                  <div className="breakdown-section-title">
                    <ShoppingCart size={14} color="#7dd3fc" />
                    <span>상인 구매가</span>
                  </div>
                  {detail.marketItem.buyFromTrader.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                      상인 직접 구매 불가
                    </div>
                  ) : (
                    <div className="market-detail-rows">
                      {detail.marketItem.buyFromTrader.map((offer, idx) => {
                        const trName = tradersById[offer.traderId]?.nameKo ?? offer.traderId.slice(-6);
                        const unlockTask = offer.taskUnlock ? tasksById[offer.taskUnlock] : null;
                        return (
                          <div
                            key={`${offer.traderId}:${offer.minTraderLevel}:${idx}`}
                            className={`market-detail-line ${idx === 0 ? "highlight" : ""}`}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
                              <span>
                                {trName} LL{offer.minTraderLevel}
                                {offer.buyLimit ? ` · 최대 ${offer.buyLimit}개` : ""}
                              </span>
                              {unlockTask && (
                                <button
                                  type="button"
                                  className="economy-badge task-link"
                                  onClick={() => onOpenQuestDetail(unlockTask.id)}
                                >
                                  해금: {unlockTask.nameKo}
                                </button>
                              )}
                            </span>
                            <strong>
                              {formatRub(offer.priceRUB)}
                              {offer.currency !== "RUB" && (
                                <small style={{ color: "var(--text-2)", marginLeft: 4, fontWeight: 500 }}>
                                  ({offer.price.toLocaleString("en-US")} {offer.currency})
                                </small>
                              )}
                            </strong>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="breakdown-section-title" style={{ marginTop: 10 }}>
                    <Coins size={14} color="var(--pmc)" />
                    <span>트레이더 매입가</span>
                  </div>
                  {detail.marketItem.sellToTrader.length === 0 ? (
                    <div style={{ fontSize: 12, color: "var(--text-2)" }}>
                      매입하는 트레이더가 없습니다.
                    </div>
                  ) : (
                    <div className="market-detail-rows">
                      {detail.marketItem.sellToTrader.slice(0, 5).map((offer, idx) => {
                        const trName = tradersById[offer.traderId]?.nameKo ?? offer.traderId.slice(-6);
                        return (
                          <div
                            key={`${offer.traderId}:${idx}`}
                            className={`market-detail-line ${idx === 0 ? "highlight" : ""}`}
                          >
                            <span>
                              {trName}
                              {idx === 0 ? " (최고가)" : ""}
                            </span>
                            <strong>{formatRub(offer.priceRUB)}</strong>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Linked Quest & Hideout Needed Breakdown */}
            {detail.needed && (
              <>
                {detail.needed.questBreakdown.length > 0 && (
                  <div className="breakdown-section">
                    <div className="breakdown-section-title">
                      <Package size={14} color="var(--accent-bright)" />
                      <span>내 퀘스트 필요 내역 ({detail.needed.questBreakdown.length}건)</span>
                    </div>
                    <div className="breakdown-list">
                      {detail.needed.questBreakdown.map((qb) => (
                        <div key={`${qb.taskId}:${qb.objectiveId}`} className="breakdown-row">
                          <div className="breakdown-row-main">
                            <div className="breakdown-row-head">
                              <button
                                type="button"
                                className="quest-name-link"
                                onClick={() => onOpenQuestDetail(qb.taskId)}
                              >
                                {qb.taskNameKo}
                              </button>
                              <span className="breakdown-sub-chip">{qb.traderNameKo}</span>
                              {qb.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                            </div>
                            <div className="breakdown-row-desc">{qb.descriptionKo}</div>
                          </div>
                          <div className="breakdown-row-right">
                            <strong style={{ fontSize: 13 }}>
                              {detail.needed?.item.isCurrency
                                ? formatCurrencyCount(qb.count, itemId)
                                : `×${qb.count}`}
                            </strong>
                            {onCompleteQuest && (
                              <button
                                type="button"
                                className="text-btn complete-action"
                                onClick={() => onCompleteQuest(qb.taskId)}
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

                {detail.needed.hideoutBreakdown.length > 0 && (
                  <div className="breakdown-section">
                    <div className="breakdown-section-title">
                      <Home size={14} color="var(--shared)" />
                      <span>내 하이드아웃 필요 내역 ({detail.needed.hideoutBreakdown.length}건)</span>
                    </div>
                    <div className="breakdown-list">
                      {detail.needed.hideoutBreakdown.map((hb) => (
                        <div key={`${hb.stationId}:${hb.level}`} className="breakdown-row">
                          <div className="breakdown-row-main">
                            <div className="breakdown-row-head">
                              <strong>
                                {hb.stationNameKo} Lv.{hb.level}
                              </strong>
                              {hb.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                            </div>
                          </div>
                          <div className="breakdown-row-right">
                            <strong style={{ fontSize: 13 }}>
                              {detail.needed?.item.isCurrency
                                ? formatCurrencyCount(hb.count, itemId)
                                : `×${hb.count}`}
                            </strong>
                            {onSetHideoutLevel && (
                              <button
                                type="button"
                                className="text-btn complete-action"
                                onClick={() => onSetHideoutLevel(hb.stationId, hb.level)}
                              >
                                <Check size={12} />
                                <span>Lv.{hb.level} 완료</span>
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Fullscreen Image Lightbox */}
      {zoomOpen && currentSrc && (
        <div
          className="item-image-lightbox"
          onClick={() => setZoomOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`${detail.nameKo} 원본 이미지`}
        >
          <button
            type="button"
            className="item-lightbox-close"
            onClick={() => setZoomOpen(false)}
            aria-label="이미지 확대 닫기"
          >
            <X size={20} />
          </button>
          <img
            src={currentSrc}
            alt={detail.nameKo}
            className="item-lightbox-img"
            onClick={(e) => e.stopPropagation()}
            onError={handleImgError}
          />
          <div className="item-lightbox-caption">
            <strong>{detail.nameKo}</strong>
            {detail.nameEn && detail.nameEn !== detail.nameKo && <span> · {detail.nameEn}</span>}
          </div>
        </div>
      )}
    </>
  );
}
