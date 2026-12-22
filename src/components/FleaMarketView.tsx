import { useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Coins,
  ExternalLink,
  Home,
  Package,
  RefreshCw,
  Search,
  Sparkles,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  FleaMarketItem,
  FleaMarketSnapshot,
  MarketGameMode,
  NeededItemMeta,
  TraderInfo,
} from "../types/tarkov";
import type { AggregatedNeededItem } from "../lib/neededItems";
import {
  evaluateSellStrategy,
  formatClockTimeKo,
  formatRelativeTimeKo,
  formatRub,
  type SellStrategyEvaluation,
} from "../lib/fleaMarket";
import { formatCurrencyCount } from "../lib/neededItems";
import { matchesKoreanQuery } from "../lib/search";

interface FleaMarketViewProps {
  marketMode: MarketGameMode;
  snapshot: FleaMarketSnapshot | null;
  loading: boolean;
  error: string | null;
  autoRefresh: boolean;
  hasIntelCenterLv3: boolean;
  tradersById: Record<string, TraderInfo>;
  neededItemsById: Record<string, NeededItemMeta>;
  neededAggById: Record<string, AggregatedNeededItem>;
  onChangeMarketMode: (mode: MarketGameMode) => void;
  onToggleAutoRefresh: (enabled: boolean) => void;
  onRefresh: () => void;
  onCompleteQuest: (taskId: string) => void;
  onSetHideoutLevel: (stationId: string, level: number) => void;
  onOpenQuestDetail: (taskId: string) => void;
  onOpenItemDetail?: (itemId: string) => void;
}

type CategoryFilter =
  | "all"
  | "barter"
  | "keys"
  | "meds"
  | "provisions"
  | "gun"
  | "mods"
  | "ammo"
  | "gear"
  | "container";

type RecFilter = "all" | "flea" | "trader";
type PriceBasis = "lastLow" | "avg24h";
type MarketSortMode =
  | "fleaDesc"
  | "perSlotDesc"
  | "avg24hDesc"
  | "deltaUp"
  | "deltaDown"
  | "traderDesc"
  | "nameAsc";

const CATEGORY_TABS: [CategoryFilter, string][] = [
  ["all", "전체"],
  ["barter", "물물교환"],
  ["keys", "열쇠"],
  ["meds", "의약품"],
  ["provisions", "식량"],
  ["gun", "총기"],
  ["mods", "부품"],
  ["ammo", "탄약"],
  ["gear", "장비"],
  ["container", "컨테이너"],
];

function matchesCategory(item: FleaMarketItem, cat: CategoryFilter): boolean {
  if (cat === "all") return true;
  const t = new Set(item.types);
  switch (cat) {
    case "barter":
      return t.has("barter");
    case "keys":
      return t.has("keys");
    case "meds":
      return t.has("meds") || t.has("injectors");
    case "provisions":
      return t.has("provisions");
    case "gun":
      return t.has("gun");
    case "mods":
      return t.has("mods");
    case "ammo":
      return t.has("ammo") || t.has("ammoBox");
    case "gear":
      return (
        t.has("armor") ||
        t.has("helmet") ||
        t.has("rig") ||
        t.has("backpack") ||
        t.has("headphones") ||
        t.has("wearable")
      );
    case "container":
      return t.has("container");
    default:
      return true;
  }
}

function MarketThumb({
  localPath,
  remoteUrl,
  alt,
  size = 44,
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
    return <Package size={Math.round(size * 0.55)} color="var(--text-2)" />;
  }

  return (
    <img
      src={src}
      alt={alt}
      width={size}
      height={size}
      loading="lazy"
      onError={() => {
        if (remoteUrl && src !== remoteUrl) setSrc(remoteUrl);
        else setSrc("");
      }}
    />
  );
}

interface EvaluatedMarketRow {
  item: FleaMarketItem;
  strategy: SellStrategyEvaluation;
  needed: AggregatedNeededItem | null;
}

export function FleaMarketView({
  marketMode,
  snapshot,
  loading,
  error,
  autoRefresh,
  hasIntelCenterLv3,
  tradersById,
  neededItemsById,
  neededAggById,
  onChangeMarketMode,
  onToggleAutoRefresh,
  onRefresh,
  onCompleteQuest,
  onSetHideoutLevel,
  onOpenQuestDetail,
  onOpenItemDetail,
}: FleaMarketViewProps) {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<CategoryFilter>("all");
  const [recFilter, setRecFilter] = useState<RecFilter>("all");
  const [neededOnly, setNeededOnly] = useState(false);
  const [fleaableOnly, setFleaableOnly] = useState(true);
  const [priceBasis, setPriceBasis] = useState<PriceBasis>("lastLow");
  const [sortMode, setSortMode] = useState<MarketSortMode>("fleaDesc");
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

  useEffect(() => {
    setVisibleLimit(60);
  }, [query, category, recFilter, neededOnly, fleaableOnly, sortMode, marketMode]);

  useEffect(() => {
    if (!selectedItemId) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelectedItemId(null);
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedItemId]);

  const evaluatedRows = useMemo<EvaluatedMarketRow[]>(() => {
    if (!snapshot) return [];
    const trimmed = query.trim();
    const out: EvaluatedMarketRow[] = [];

    for (const item of snapshot.items) {
      if (fleaableOnly && (item.isNoFlea || (!item.lastLowPrice && !item.avg24hPrice))) {
        continue;
      }
      if (!matchesCategory(item, category)) continue;
      const needed = neededAggById[item.id] ?? null;
      if (neededOnly && !needed) continue;

      if (
        trimmed &&
        !matchesKoreanQuery(trimmed, [
          item.nameKo,
          item.nameEn,
          item.shortNameKo,
          item.shortNameEn,
        ])
      ) {
        continue;
      }

      const strategy = evaluateSellStrategy(
        item,
        snapshot,
        hasIntelCenterLv3,
        priceBasis,
      );

      if (recFilter === "flea" && strategy.recommendation !== "flea") continue;
      if (recFilter === "trader" && strategy.recommendation !== "trader") continue;

      out.push({ item, strategy, needed });
    }

    out.sort((a, b) => {
      switch (sortMode) {
        case "perSlotDesc":
          return (
            b.strategy.pricePerSlot - a.strategy.pricePerSlot ||
            b.strategy.fleaGross - a.strategy.fleaGross ||
            a.item.nameKo.localeCompare(b.item.nameKo, "ko")
          );
        case "avg24hDesc":
          return (
            (b.item.avg24hPrice ?? 0) - (a.item.avg24hPrice ?? 0) ||
            b.strategy.fleaGross - a.strategy.fleaGross ||
            a.item.nameKo.localeCompare(b.item.nameKo, "ko")
          );
        case "deltaUp":
          return (
            (b.item.changeLast48hPercent ?? -9999) -
              (a.item.changeLast48hPercent ?? -9999) ||
            b.strategy.fleaGross - a.strategy.fleaGross
          );
        case "deltaDown":
          return (
            (a.item.changeLast48hPercent ?? 9999) -
              (b.item.changeLast48hPercent ?? 9999) ||
            b.strategy.fleaGross - a.strategy.fleaGross
          );
        case "traderDesc":
          return (
            b.strategy.traderPrice - a.strategy.traderPrice ||
            b.strategy.fleaGross - a.strategy.fleaGross ||
            a.item.nameKo.localeCompare(b.item.nameKo, "ko")
          );
        case "nameAsc":
          return a.item.nameKo.localeCompare(b.item.nameKo, "ko");
        case "fleaDesc":
        default:
          return (
            b.strategy.fleaGross - a.strategy.fleaGross ||
            b.strategy.bestNetPrice - a.strategy.bestNetPrice ||
            a.item.nameKo.localeCompare(b.item.nameKo, "ko")
          );
      }
    });

    return out;
  }, [
    snapshot,
    query,
    fleaableOnly,
    category,
    neededOnly,
    neededAggById,
    hasIntelCenterLv3,
    priceBasis,
    recFilter,
    sortMode,
  ]);

  const displayedRows = useMemo(
    () => evaluatedRows.slice(0, visibleLimit),
    [evaluatedRows, visibleLimit],
  );

  const neededCountInMarket = useMemo(() => {
    if (!snapshot) return 0;
    let cnt = 0;
    for (const item of snapshot.items) {
      if (neededAggById[item.id]) cnt += 1;
    }
    return cnt;
  }, [snapshot, neededAggById]);

  const selectedDetail = useMemo(() => {
    if (!selectedItemId || !snapshot) return null;
    const item = snapshot.itemsById[selectedItemId];
    if (!item) return null;
    const lowEval = evaluateSellStrategy(item, snapshot, hasIntelCenterLv3, "lastLow");
    const avgEval = evaluateSellStrategy(item, snapshot, hasIntelCenterLv3, "avg24h");
    const needed = neededAggById[item.id] ?? null;
    return { item, lowEval, avgEval, needed };
  }, [selectedItemId, snapshot, hasIntelCenterLv3, neededAggById]);

  const snapshotFreshnessIso =
    snapshot?.latestItemScanIso || snapshot?.serverLastModified || null;

  return (
    <main className="selector-page market-page">
      <div className="selector-inner">
        {/* Market Header & Mode Switch */}
        <section className="market-header-card">
          <div className="market-header-top">
            <div className="market-header-title-block">
              <div className="mode-segmented" role="group" aria-label="플리마켓 게임 모드 선택">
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

              <div>
                <div className="market-title-line">
                  <strong>
                    {marketMode === "pve" ? "PVE 플리마켓 시세" : "PVP 영구 세션 플리마켓 시세"}
                  </strong>
                  {hasIntelCenterLv3 && (
                    <span className="quest-p-tag ll-1">정보 센터 Lv.3 (수수료 -30%)</span>
                  )}
                </div>
                <div className="market-meta-line">
                  {snapshot ? (
                    <>
                      <span>
                        시세 보유{" "}
                        <strong>{snapshot.fleaPricedCount.toLocaleString("ko-KR")}</strong>종 / 전체{" "}
                        {snapshot.totalItems.toLocaleString("ko-KR")}종
                      </span>
                      <span>
                        · 스냅샷: <strong>{formatRelativeTimeKo(snapshotFreshnessIso)}</strong>
                      </span>
                      <span>
                        · 조회 시각: <strong>{formatClockTimeKo(snapshot.fetchedAtMs)}</strong>
                      </span>
                    </>
                  ) : loading ? (
                    <span>json.tarkov.dev 실시간 시세 데이터를 불러오는 중...</span>
                  ) : (
                    <span>아직 불러온 시세 데이터가 없습니다.</span>
                  )}
                </div>
              </div>
            </div>

            <div className="market-header-controls">
              <div className="filter-pill-group" role="group" aria-label="기준 시세 선택">
                <button
                  type="button"
                  className={`toggle-pill ${priceBasis === "lastLow" ? "active" : ""}`}
                  onClick={() => setPriceBasis("lastLow")}
                >
                  최저가 기준
                </button>
                <button
                  type="button"
                  className={`toggle-pill ${priceBasis === "avg24h" ? "active" : ""}`}
                  onClick={() => setPriceBasis("avg24h")}
                >
                  24h 평균 기준
                </button>
              </div>

              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={autoRefresh}
                  onChange={(e) => onToggleAutoRefresh(e.target.checked)}
                />
                <span>자동 갱신 (5분)</span>
              </label>

              <button
                type="button"
                className="hud-pill-btn accent"
                disabled={loading}
                onClick={onRefresh}
              >
                <RefreshCw size={13} className={loading ? "spin-icon" : ""} />
                <span>{loading ? "갱신 중..." : "새로고침"}</span>
              </button>
            </div>
          </div>

          {error && (
            <div className="manual-feedback err" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
              <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <AlertCircle size={14} />
                {error}
              </span>
              <button type="button" className="text-btn" onClick={onRefresh}>
                다시 시도
              </button>
            </div>
          )}
        </section>

        {/* Search, Sort & Filter Toolbar */}
        <section className="needed-toolbar" style={{ marginTop: 12 }}>
          <div className="needed-toolbar-top">
            <div className="search-input-wrap" style={{ flex: 1, minWidth: 240 }}>
              <Search size={16} color="var(--text-2)" />
              <input
                type="text"
                className="search-input"
                aria-label="플리마켓 아이템 검색"
                placeholder="아이템명 검색 (한글 / 영문 / 초성, 예: 그래픽카드, 레덱스, LEDX, ㄱㄹㅍ)..."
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
              aria-label="시세 정렬"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as MarketSortMode)}
            >
              <option value="fleaDesc">플리 최저가 높은순</option>
              <option value="perSlotDesc">칸당 단가 높은순</option>
              <option value="avg24hDesc">24h 평균가 높은순</option>
              <option value="deltaUp">48h 상승률 높은순</option>
              <option value="deltaDown">48h 하락률 높은순</option>
              <option value="traderDesc">트레이더 매입가 높은순</option>
              <option value="nameAsc">이름순</option>
            </select>
          </div>

          <div className="needed-toolbar-bottom">
            <div className="filter-pill-group" role="group" aria-label="카테고리 필터">
              {CATEGORY_TABS.map(([catKey, label]) => (
                <button
                  key={catKey}
                  type="button"
                  className={`toggle-pill ${category === catKey ? "active" : ""}`}
                  onClick={() => setCategory(catKey)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="needed-toolbar-bottom">
            <div className="needed-toggles-row">
              <label className={`inline-check-pill submit-toggle ${neededOnly ? "active" : ""}`}>
                <input
                  type="checkbox"
                  checked={neededOnly}
                  onChange={(e) => setNeededOnly(e.target.checked)}
                />
                <Package size={13} />
                <span>보관 필요만 (내 퀘스트·은신처)</span>
                <span className="pill-count">{neededCountInMarket}</span>
              </label>

              <label className="inline-check-pill">
                <input
                  type="checkbox"
                  checked={fleaableOnly}
                  onChange={(e) => setFleaableOnly(e.target.checked)}
                />
                <span>플리 가능만</span>
              </label>
            </div>

            <div className="filter-pill-group" role="group" aria-label="판매 추천 필터">
              {(
                [
                  ["all", "전체 추천"],
                  ["flea", "플리 추천"],
                  ["trader", "상인 추천"],
                ] as [RecFilter, string][]
              ).map(([rk, label]) => (
                <button
                  key={rk}
                  type="button"
                  className={`toggle-pill ${recFilter === rk ? "active" : ""}`}
                  onClick={() => setRecFilter(rk)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Results Bar */}
        <div className="section-bar" style={{ marginTop: 12 }}>
          <div className="section-bar-left">
            <span>
              검색 결과 <strong>{evaluatedRows.length.toLocaleString("ko-KR")}종</strong>
            </span>
          </div>
          <div style={{ fontSize: 11.5, color: "var(--text-2)" }}>
            항목 클릭 시 플리 수수료 · 전체 트레이더 매입가 · 퀘스트/하이드아웃 사용처를 확인합니다
          </div>
        </div>

        {/* Item Rows */}
        {!snapshot && loading ? (
          <div className="empty-state-box" style={{ marginTop: 12 }}>
            <div className="spinner" />
            <strong>
              {marketMode === "pve" ? "PVE" : "PVP 영구"} 플리마켓 시세를 불러오는 중...
            </strong>
          </div>
        ) : evaluatedRows.length === 0 ? (
          <div className="empty-state-box" style={{ marginTop: 12 }}>
            <Sparkles size={24} color="var(--accent-bright)" />
            <strong>조건에 맞는 시세 항목이 없습니다</strong>
            <span style={{ fontSize: 12, color: "var(--text-1)" }}>
              검색어나 카테고리 · `플리 가능만` 필터를 조정해 보세요.
            </span>
          </div>
        ) : (
          <div className="market-list" style={{ marginTop: 10 }}>
            {displayedRows.map(({ item, strategy, needed }) => {
              const delta = item.changeLast48hPercent;
              const bestTraderName =
                item.bestTraderOffer && tradersById[item.bestTraderOffer.traderId]?.nameKo
                  ? tradersById[item.bestTraderOffer.traderId].nameKo
                  : "상인";
              const localIcon = neededItemsById[item.id]?.localIconPath;
              const scanIso = item.lastScan || item.updated;

              return (
                <button
                  key={item.id}
                  type="button"
                  className="market-item-row"
                  onClick={() =>
                    onOpenItemDetail ? onOpenItemDetail(item.id) : setSelectedItemId(item.id)
                  }
                >
                  <div className="market-item-left">
                    <div className="market-thumb-wrap">
                      <MarketThumb
                        localPath={localIcon}
                        remoteUrl={item.iconLink}
                        alt={item.nameKo}
                        size={44}
                      />
                      <span className="market-slot-tag">
                        {item.width}×{item.height}
                      </span>
                    </div>

                    <div className="market-item-names">
                      <div className="market-name-line">
                        <strong className="market-name-ko">{item.nameKo}</strong>
                        {needed ? (
                          <span className="market-need-pill needed">
                            보관 필요 · ×{needed.totalCount}
                            {needed.totalFirCount > 0 ? ` (FIR ${needed.totalFirCount})` : ""}
                          </span>
                        ) : (
                          <span className="market-need-pill sellable">판매 가능</span>
                        )}
                      </div>
                      {item.nameKo !== item.nameEn && (
                        <div className="market-name-en">{item.nameEn}</div>
                      )}
                      <div className="market-item-sub">
                        {item.minLevelForFlea !== null && (
                          <span>플리 Lv.{item.minLevelForFlea}</span>
                        )}
                        {item.lastOfferCount !== null && (
                          <span>매물 {item.lastOfferCount.toLocaleString("ko-KR")}건</span>
                        )}
                        {scanIso && <span>스캔 {formatRelativeTimeKo(scanIso)}</span>}
                      </div>
                    </div>
                  </div>

                  <div className="market-price-col">
                    {strategy.canSellOnFlea ? (
                      <>
                        <div className="market-price-main">{formatRub(strategy.fleaGross)}</div>
                        <div className="market-price-sub">
                          {item.avg24hPrice && (
                            <span>24h 평균 {formatRub(item.avg24hPrice)}</span>
                          )}
                          {delta !== null && (
                            <span
                              className={`market-delta-pill ${
                                delta > 0.2 ? "up" : delta < -0.2 ? "down" : "flat"
                              }`}
                            >
                              {delta > 0 ? (
                                <TrendingUp size={10} />
                              ) : delta < 0 ? (
                                <TrendingDown size={10} />
                              ) : null}
                              {delta > 0 ? `+${delta.toFixed(1)}%` : `${delta.toFixed(1)}%`}
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="market-no-flea">플리 거래 불가</div>
                    )}
                  </div>

                  <div className="market-slot-col">
                    <div className="market-slot-val">
                      {strategy.bestNetPrice > 0 ? `${formatRub(strategy.pricePerSlot)}/칸` : "-"}
                    </div>
                    <div className="market-slot-sub">{item.slots}칸 기준 순수익</div>
                  </div>

                  <div className="market-rec-col">
                    {strategy.recommendation === "flea" ? (
                      <>
                        <span className="market-rec-pill flea">플리 판매 추천</span>
                        <div className="market-rec-detail">
                          실수령 {formatRub(strategy.fleaNet)}
                          {strategy.traderPrice > 0 && strategy.advantageRub > 0 && (
                            <span className="market-rec-adv">
                              {" "}
                              (+{formatRub(strategy.advantageRub)})
                            </span>
                          )}
                        </div>
                      </>
                    ) : strategy.recommendation === "trader" ? (
                      <>
                        <span className="market-rec-pill trader">{bestTraderName} 추천</span>
                        <div className="market-rec-detail">
                          {formatRub(strategy.traderPrice)}
                          {strategy.canSellOnFlea && strategy.advantageRub > 0 && (
                            <span className="market-rec-adv">
                              {" "}
                              (+{formatRub(strategy.advantageRub)})
                            </span>
                          )}
                        </div>
                      </>
                    ) : (
                      <span className="market-rec-pill none">매입가 없음</span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {displayedRows.length < evaluatedRows.length && (
          <div style={{ display: "flex", justifyContent: "center", paddingTop: 12 }}>
            <button
              type="button"
              className="hud-pill-btn"
              onClick={() => setVisibleLimit((n) => n + 60)}
            >
              더 보기 ({displayedRows.length.toLocaleString("ko-KR")} /{" "}
              {evaluatedRows.length.toLocaleString("ko-KR")})
            </button>
          </div>
        )}
      </div>

      {/* Item Market Detail Modal */}
      {selectedDetail && (
        <div
          className="modal-backdrop"
          onClick={() => setSelectedItemId(null)}
          role="dialog"
          aria-modal="true"
          aria-label={selectedDetail.item.nameKo}
        >
          <div
            className="modal-panel market-detail-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="breakdown-header">
              <div className="breakdown-title-wrap">
                <div className="item-thumb-box" style={{ width: 62, height: 62 }}>
                  <MarketThumb
                    localPath={neededItemsById[selectedDetail.item.id]?.localIconPath}
                    remoteUrl={selectedDetail.item.iconLink}
                    alt={selectedDetail.item.nameKo}
                    size={54}
                  />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: 17 }}>{selectedDetail.item.nameKo}</h2>
                  {selectedDetail.item.nameKo !== selectedDetail.item.nameEn && (
                    <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                      {selectedDetail.item.nameEn}
                    </div>
                  )}
                  <div className="breakdown-badges">
                    <span className={`nav-sub-pill mode-${marketMode}`}>
                      {marketMode === "pve" ? "PVE" : "PVP 영구"}
                    </span>
                    <span className="breakdown-sub-chip">
                      {selectedDetail.item.width}×{selectedDetail.item.height} ({selectedDetail.item.slots}칸)
                    </span>
                    {selectedDetail.item.basePrice > 0 && (
                      <span className="breakdown-sub-chip">
                        기준가 {formatRub(selectedDetail.item.basePrice)}
                      </span>
                    )}
                    {selectedDetail.item.minLevelForFlea !== null && (
                      <span className="breakdown-sub-chip">
                        플리 해금 Lv.{selectedDetail.item.minLevelForFlea}
                      </span>
                    )}
                    {selectedDetail.item.wikiLink && (
                      <a
                        href={selectedDetail.item.wikiLink}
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
                aria-label="시세 상세 닫기"
              >
                <X size={16} />
              </button>
            </div>

            <div className="breakdown-body">
              <div className="market-compare-grid">
                <div className="market-compare-card">
                  <div className="breakdown-section-title">
                    <TrendingUp size={14} color="var(--accent-bright)" />
                    <span>플리마켓 판매 수익</span>
                  </div>
                  {selectedDetail.item.isNoFlea ||
                  (!selectedDetail.item.lastLowPrice && !selectedDetail.item.avg24hPrice) ? (
                    <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>
                      플리마켓 등록 불가 또는 최근 시세 없음
                    </div>
                  ) : (
                    <div className="market-detail-rows">
                      <div className="market-detail-line">
                        <span>최신 최저가</span>
                        <strong>
                          {selectedDetail.item.lastLowPrice
                            ? formatRub(selectedDetail.item.lastLowPrice)
                            : "-"}
                        </strong>
                      </div>
                      <div className="market-detail-line">
                        <span>
                          수수료 ({hasIntelCenterLv3 ? "-30% 적용" : "기본"} · 최저가 기준)
                        </span>
                        <span style={{ color: "#fca5a5" }}>
                          -{formatRub(selectedDetail.lowEval.fleaFee)}
                        </span>
                      </div>
                      <div className="market-detail-line highlight">
                        <span>플리 실수령 (최저가)</span>
                        <strong style={{ color: "var(--pmc)" }}>
                          {formatRub(selectedDetail.lowEval.fleaNet)}
                        </strong>
                      </div>
                      <div className="market-detail-line">
                        <span>24시간 평균가 (실수령)</span>
                        <span>
                          {selectedDetail.item.avg24hPrice
                            ? `${formatRub(selectedDetail.item.avg24hPrice)} (${formatRub(selectedDetail.avgEval.fleaNet)})`
                            : "-"}
                        </span>
                      </div>
                      {(selectedDetail.item.low24hPrice || selectedDetail.item.high24hPrice) && (
                        <div className="market-detail-line">
                          <span>24시간 최저 ~ 최고</span>
                          <span>
                            {selectedDetail.item.low24hPrice
                              ? formatRub(selectedDetail.item.low24hPrice)
                              : "-"}{" "}
                            ~{" "}
                            {selectedDetail.item.high24hPrice
                              ? formatRub(selectedDetail.item.high24hPrice)
                              : "-"}
                          </span>
                        </div>
                      )}
                      {selectedDetail.item.lastScan && (
                        <div className="market-detail-line">
                          <span>최종 스캔</span>
                          <span>{formatRelativeTimeKo(selectedDetail.item.lastScan)}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="market-compare-card">
                  <div className="breakdown-section-title">
                    <Coins size={14} color="var(--pmc)" />
                    <span>트레이더 매입가 비교</span>
                  </div>
                  {selectedDetail.item.sellToTrader.length === 0 ? (
                    <div style={{ fontSize: 12.5, color: "var(--text-2)" }}>
                      매입하는 트레이더가 없습니다.
                    </div>
                  ) : (
                    <div className="market-detail-rows">
                      {selectedDetail.item.sellToTrader.map((offer, idx) => {
                        const trName =
                          tradersById[offer.traderId]?.nameKo ?? offer.traderId;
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

              {/* Linked Quest & Hideout Needed Breakdown */}
              {selectedDetail.needed && (
                <>
                  {selectedDetail.needed.questBreakdown.length > 0 && (
                    <div className="breakdown-section">
                      <div className="breakdown-section-title">
                        <Package size={14} color="var(--accent-bright)" />
                        <span>
                          내 퀘스트 필요 내역 ({selectedDetail.needed.questBreakdown.length}건)
                        </span>
                      </div>
                      <div className="breakdown-list">
                        {selectedDetail.needed.questBreakdown.map((qb) => (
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
                                {qb.foundInRaid && <span className="fir-tag-sm">FIR</span>}
                              </div>
                              <div className="breakdown-row-desc">{qb.descriptionKo}</div>
                            </div>
                            <div className="breakdown-row-right">
                              <strong style={{ fontSize: 13 }}>
                                {selectedDetail.needed?.item.isCurrency
                                  ? formatCurrencyCount(qb.count, selectedDetail.item.id)
                                  : `×${qb.count}`}
                              </strong>
                              <button
                                type="button"
                                className="text-btn complete-action"
                                onClick={() => onCompleteQuest(qb.taskId)}
                              >
                                <CheckCircle2 size={12} />
                                <span>완료</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {selectedDetail.needed.hideoutBreakdown.length > 0 && (
                    <div className="breakdown-section">
                      <div className="breakdown-section-title">
                        <Home size={14} color="var(--shared)" />
                        <span>
                          내 하이드아웃 필요 내역 ({selectedDetail.needed.hideoutBreakdown.length}건)
                        </span>
                      </div>
                      <div className="breakdown-list">
                        {selectedDetail.needed.hideoutBreakdown.map((hb) => (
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
                                {selectedDetail.needed?.item.isCurrency
                                  ? formatCurrencyCount(hb.count, selectedDetail.item.id)
                                  : `×${hb.count}`}
                              </strong>
                              <button
                                type="button"
                                className="text-btn complete-action"
                                onClick={() => onSetHideoutLevel(hb.stationId, hb.level)}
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
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
