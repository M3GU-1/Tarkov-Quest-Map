import { useEffect, useMemo, useState } from "react";
import {
  Bell,
  BusFront,
  Check,
  CheckCheck,
  Clock,
  FolderOpen,
  Package,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Shield,
  TrendingUp,
  X,
} from "lucide-react";
import type {
  ItemBrief,
  MailExpiryAttachment,
  MailExpiryCategory,
  MailExpiryItem,
  MapConfigEntry,
  NeededItemMeta,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import {
  formatCurrencyAmount,
  formatRemainingKo,
  isCurrencyTpl,
  normalizeEftMapKey,
  summarizeMailInbox,
} from "../lib/eftLogInsights";
import { isTauriRuntime } from "../lib/persistence";

interface ExpiryInboxModalProps {
  isOpen: boolean;
  mails: MailExpiryItem[];
  dismissedIds: Set<string>;
  itemsLookupById: Record<string, ItemBrief>;
  neededItemsById: Record<string, NeededItemMeta>;
  tradersById: Record<string, TraderInfo>;
  tasksById: Record<string, TarkovTask>;
  mapsConfig: Record<string, MapConfigEntry>;
  logsDir: string;
  loading: boolean;
  onClose: () => void;
  onDismissIds: (ids: string[]) => void;
  onRestoreIds: (ids: string[]) => void;
  onClearDismissed: () => void;
  onRefreshFromDisk: () => void;
  onUploadLogFiles: (files: File[]) => void;
  onOpenQuestDetail: (taskId: string) => void;
  onOpenLogSettings: () => void;
}

type CategoryFilter = "all" | "insurance" | "flea" | "quest_reward" | "btr_delivery" | "system";
type StatusFilter = "pending" | "all_undismissed" | "dismissed";

function categoryLabel(cat: MailExpiryCategory): string {
  switch (cat) {
    case "insurance":
      return "보험 회수";
    case "flea_sale":
      return "플리 판매금";
    case "flea_return":
      return "플리 미판매 반환";
    case "quest_reward":
      return "퀘스트 보상";
    case "btr_delivery":
      return "BTR 배송";
    default:
      return "시스템 우편";
  }
}

interface GroupedAttachment {
  key: string;
  tpl: string;
  count: number;
  foundInRaid: boolean;
  durability?: number | null;
  maxDurability?: number | null;
  modCount: number;
}

function groupMailAttachments(items: MailExpiryAttachment[]): GroupedAttachment[] {
  if (items.length === 0) return [];
  const itemIds = new Set(
    items.map((it) => it.itemId).filter((v): v is string => Boolean(v)),
  );
  const childCountByParent = new Map<string, number>();
  for (const it of items) {
    if (it.parentId && itemIds.has(it.parentId)) {
      childCountByParent.set(
        it.parentId,
        (childCountByParent.get(it.parentId) ?? 0) + 1,
      );
    }
  }

  const topLevel = items.filter((it) => !it.parentId || !itemIds.has(it.parentId));
  return topLevel.map((it, idx) => ({
    key: it.itemId ?? `${it.tpl}:${idx}`,
    tpl: it.tpl,
    count: it.count,
    foundInRaid: it.foundInRaid,
    durability: it.durability,
    maxDurability: it.maxDurability,
    modCount: it.itemId ? childCountByParent.get(it.itemId) ?? 0 : 0,
  }));
}

export function ExpiryInboxModal({
  isOpen,
  mails,
  dismissedIds,
  itemsLookupById,
  neededItemsById,
  tradersById,
  tasksById,
  mapsConfig,
  logsDir,
  loading,
  onClose,
  onDismissIds,
  onRestoreIds,
  onClearDismissed,
  onRefreshFromDisk,
  onUploadLogFiles,
  onOpenQuestDetail,
  onOpenLogSettings,
}: ExpiryInboxModalProps) {
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("pending");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const isTauri = isTauriRuntime();

  useEffect(() => {
    if (!isOpen) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  const summary = useMemo(
    () => summarizeMailInbox(mails, dismissedIds, nowMs),
    [mails, dismissedIds, nowMs],
  );

  const filteredMails = useMemo(() => {
    return mails
      .filter((m) => {
        const isDismissed = dismissedIds.has(m.id);
        const rem = m.expiresAtMs - nowMs;
        if (statusFilter === "pending") {
          if (isDismissed || rem <= 0) return false;
        } else if (statusFilter === "all_undismissed") {
          if (isDismissed) return false;
        } else if (statusFilter === "dismissed") {
          if (!isDismissed) return false;
        }

        if (categoryFilter === "insurance" && m.category !== "insurance") return false;
        if (
          categoryFilter === "flea" &&
          m.category !== "flea_sale" &&
          m.category !== "flea_return"
        ) {
          return false;
        }
        if (categoryFilter === "quest_reward" && m.category !== "quest_reward") return false;
        if (categoryFilter === "btr_delivery" && m.category !== "btr_delivery") return false;
        if (categoryFilter === "system" && m.category !== "system") return false;
        return true;
      })
      .sort((a, b) => {
        if (statusFilter === "dismissed") return b.dt - a.dt;
        const aExpired = a.expiresAtMs <= nowMs;
        const bExpired = b.expiresAtMs <= nowMs;
        if (aExpired !== bExpired) return aExpired ? 1 : -1;
        return a.expiresAtMs - b.expiresAtMs;
      });
  }, [mails, dismissedIds, statusFilter, categoryFilter, nowMs]);

  if (!isOpen) return null;

  const resolveItemInfo = (tpl: string): { nameKo: string; iconLink?: string } => {
    const lk = itemsLookupById[tpl];
    if (lk) {
      return { nameKo: lk.nameKo || lk.nameEn || tpl, iconLink: lk.iconLink };
    }
    const nd = neededItemsById[tpl];
    if (nd) {
      return {
        nameKo: nd.nameKo || nd.nameEn || tpl,
        iconLink: nd.iconLink || (nd.localIconPath ? `/${nd.localIconPath}` : undefined),
      };
    }
    return { nameKo: `아이템 (${tpl.slice(-6)})` };
  };

  const currencyEntries = Object.entries(summary.currencyTotals).filter(([, v]) => v > 0);
  const urgentThresholdMs = 24 * 3600 * 1000;

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="우편 만료 알림함"
    >
      <div
        className="modal-panel expiry-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="settings-header">
          <div className="settings-title-group">
            <Bell size={18} color={summary.urgentCount > 0 ? "var(--danger)" : "var(--accent)"} />
            <div>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <h2 style={{ margin: 0, fontSize: 16 }}>우편 만료 알림함</h2>
                <span className="nav-sub-pill">대기 {summary.activeCount}건</span>
                {summary.urgentCount > 0 && (
                  <span className="expiry-urgent-badge">
                    24시간 내 만료 {summary.urgentCount}건
                  </span>
                )}
              </div>
              <div style={{ fontSize: 11.5, color: "var(--text-1)" }}>
                보험 회수 · BTR 배송 · 플리마켓 판매금/반환 · 퀘스트 보상 수령 기한 추적 (게임 내 수령 시 로그가 남지 않으므로 수령 후 완료 표시하세요)
              </div>
            </div>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {isTauri && logsDir.trim() && (
              <button
                type="button"
                className="hud-pill-btn"
                disabled={loading}
                onClick={onRefreshFromDisk}
                title="로그 다시 스캔"
              >
                <RefreshCw size={13} className={loading ? "spin" : undefined} />
                <span>새로고침</span>
              </button>
            )}
            <label className="hud-pill-btn" style={{ cursor: "pointer" }}>
              <FolderOpen size={13} />
              <span>로그 선택</span>
              <input
                type="file"
                style={{ display: "none" }}
                aria-label="알림함용 EFT 로그 폴더 선택"
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
                multiple
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onUploadLogFiles(Array.from(e.target.files));
                  }
                  e.target.value = "";
                }}
              />
            </label>
            <button
              type="button"
              className="icon-btn-sm"
              onClick={onClose}
              aria-label="만료 알림함 닫기"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Summary & Filters */}
        <div className="expiry-toolbar">
          <div className="expiry-filter-row">
            <div className="filter-pill-group" role="group" aria-label="카테고리 필터">
              {(
                [
                  ["all", "전체"],
                  ["insurance", "보험 회수"],
                  ["btr_delivery", "BTR 배송"],
                  ["flea", "플리마켓"],
                  ["quest_reward", "퀘스트 보상"],
                  ["system", "기타"],
                ] as [CategoryFilter, string][]
              ).map(([cat, label]) => (
                <button
                  key={cat}
                  type="button"
                  className={`toggle-pill ${categoryFilter === cat ? "active" : ""}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="filter-pill-group" role="group" aria-label="상태 필터">
              {(
                [
                  ["pending", "수령 대기"],
                  ["all_undismissed", "만료 포함"],
                  ["dismissed", `수령 완료됨 (${dismissedIds.size})`],
                ] as [StatusFilter, string][]
              ).map(([st, label]) => (
                <button
                  key={st}
                  type="button"
                  className={`toggle-pill ${statusFilter === st ? "active" : ""}`}
                  onClick={() => setStatusFilter(st)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="expiry-summary-row">
            <div className="expiry-currency-summary">
              <span style={{ fontSize: 11.5, color: "var(--text-1)", fontWeight: 700 }}>
                미수령 화폐 합계:
              </span>
              {currencyEntries.length > 0 ? (
                currencyEntries.map(([tpl, amt]) => (
                  <span key={tpl} className="expiry-money-pill">
                    {formatCurrencyAmount(tpl, amt)}
                  </span>
                ))
              ) : (
                <span style={{ fontSize: 11.5, color: "var(--text-2)" }}>없음</span>
              )}
            </div>

            <div style={{ display: "flex", gap: 6 }}>
              {statusFilter !== "dismissed" && filteredMails.length > 0 && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => onDismissIds(filteredMails.map((m) => m.id))}
                >
                  <CheckCheck size={12} />
                  <span>현재 목록 모두 수령 처리</span>
                </button>
              )}
              {statusFilter === "dismissed" && dismissedIds.size > 0 && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={onClearDismissed}
                >
                  <RotateCcw size={12} />
                  <span>수령 기록 초기화</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="settings-body expiry-body">
          {mails.length === 0 ? (
            <div className="expiry-empty-box">
              <Bell size={24} color="var(--text-2)" />
              <div style={{ fontSize: 14, fontWeight: 700 }}>
                감지된 만료 우편 내역이 없습니다
              </div>
              <div style={{ fontSize: 12, color: "var(--text-1)", lineHeight: 1.55, maxWidth: 460 }}>
                EFT 로그 폴더를 스캔하거나 게임 중 실시간 감시를 켜두면 보험 회수·플리 판매금·퀘스트 보상의
                만료 카운트다운이 자동으로 표시됩니다.
              </div>
              <button
                type="button"
                className="hud-pill-btn"
                onClick={() => {
                  onClose();
                  onOpenLogSettings();
                }}
              >
                <ScrollText size={13} />
                <span>로그 연동 설정 열기</span>
              </button>
            </div>
          ) : filteredMails.length === 0 ? (
            <div className="expiry-empty-box">
              <Check size={24} color="var(--pmc)" />
              <div style={{ fontSize: 13.5, fontWeight: 700 }}>
                {statusFilter === "pending"
                  ? "수령 대기 중인 만료 예정 우편이 없습니다"
                  : "선택한 조건에 해당하는 우편이 없습니다"}
              </div>
            </div>
          ) : (
            <div className="expiry-card-list">
              {filteredMails.map((m) => {
                const remMs = m.expiresAtMs - nowMs;
                const isExpired = remMs <= 0;
                const isUrgent = !isExpired && remMs <= urgentThresholdMs;
                const isDismissed = dismissedIds.has(m.id);
                const traderName = tradersById[m.traderId]?.nameKo ??
                  (m.traderId === "5ac3b934156ae10c4430e83c" ? "라그만(플리마켓)" : m.traderId.slice(0, 8));
                const groupedItems = groupMailAttachments(m.items);
                const mapKey = normalizeEftMapKey(m.locationRaw);
                const mapNameKo = mapKey ? mapsConfig[mapKey]?.nameKo : m.locationRaw;
                const task = m.taskId ? tasksById[m.taskId] : undefined;
                const soldInfo = m.soldItemTpl ? resolveItemInfo(m.soldItemTpl) : null;

                return (
                  <article
                    key={m.id}
                    className={`expiry-mail-card ${isUrgent && !isDismissed ? "urgent" : ""} ${
                      isExpired && !isDismissed ? "expired" : ""
                    }`}
                  >
                    <div className="expiry-mail-head">
                      <div className="expiry-mail-head-left">
                        <span className={`expiry-cat-pill cat-${m.category}`}>
                          {m.category === "insurance" && <Shield size={11} />}
                          {(m.category === "flea_sale" || m.category === "flea_return") && (
                            <TrendingUp size={11} />
                          )}
                          {m.category === "quest_reward" && <Package size={11} />}
                          {m.category === "btr_delivery" && <BusFront size={11} />}
                          <span>{categoryLabel(m.category)}</span>
                        </span>
                        <span className="expiry-trader-name">{traderName}</span>
                        {m.gameMode !== "unknown" && (
                          <span className="quest-p-tag">{m.gameMode.toUpperCase()}</span>
                        )}
                        {mapNameKo && (
                          <span className="quest-p-tag step">{mapNameKo}</span>
                        )}
                      </div>

                      <div className="expiry-mail-head-right">
                        <span
                          className={`expiry-countdown-pill ${
                            isExpired ? "expired" : isUrgent ? "urgent" : "active"
                          }`}
                          title={`만료 시각: ${new Date(m.expiresAtMs).toLocaleString("ko-KR")}`}
                        >
                          <Clock size={11} />
                          <span>{isExpired ? "만료됨" : `${formatRemainingKo(remMs)} 남음`}</span>
                        </span>

                        {isDismissed ? (
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => onRestoreIds([m.id])}
                          >
                            <RotateCcw size={12} />
                            <span>복원</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="text-btn"
                            onClick={() => onDismissIds([m.id])}
                            title="수령 완료 처리하여 목록에서 숨기기"
                          >
                            <Check size={12} />
                            <span>수령 완료</span>
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="expiry-mail-body">
                      {m.category === "flea_sale" && soldInfo && (
                        <div className="expiry-flea-sale-line">
                          {soldInfo.iconLink && (
                            <img src={soldInfo.iconLink} alt="" width={24} height={24} />
                          )}
                          <strong>{soldInfo.nameKo}</strong>
                          {(m.soldItemCount ?? 1) > 1 && <span>×{m.soldItemCount}</span>}
                          {m.buyerNickname && (
                            <span style={{ color: "var(--text-1)", fontSize: 11.5 }}>
                              → 구매자: <code>{m.buyerNickname}</code>
                            </span>
                          )}
                        </div>
                      )}

                      {m.category === "quest_reward" && m.taskId && (
                        <div className="expiry-quest-line">
                          <span>퀘스트:</span>
                          {task ? (
                            <button
                              type="button"
                              className="quest-name-link"
                              style={{ fontSize: 12.5 }}
                              onClick={() => onOpenQuestDetail(task.id)}
                            >
                              {task.nameKo}
                            </button>
                          ) : (
                            <code>{m.taskId}</code>
                          )}
                        </div>
                      )}

                      {groupedItems.length > 0 && (
                        <div className="expiry-items-chips">
                          {groupedItems.map((att) => {
                            if (isCurrencyTpl(att.tpl)) {
                              return (
                                <span key={att.key} className="expiry-item-chip money">
                                  {formatCurrencyAmount(att.tpl, att.count)}
                                </span>
                              );
                            }
                            const info = resolveItemInfo(att.tpl);
                            return (
                              <span key={att.key} className="expiry-item-chip">
                                {info.iconLink && (
                                  <img src={info.iconLink} alt="" width={18} height={18} />
                                )}
                                <span>{info.nameKo}</span>
                                {att.count > 1 && <strong>×{att.count}</strong>}
                                {att.modCount > 0 && (
                                  <small className="chip-sub">+{att.modCount}파츠</small>
                                )}
                                {att.durability != null && att.maxDurability != null && (
                                  <small className="chip-sub">
                                    {Math.round(att.durability)}/{Math.round(att.maxDurability)}
                                  </small>
                                )}
                                {att.foundInRaid && <small className="chip-fir">FIR</small>}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    <div className="expiry-mail-foot">
                      <span>수신: {m.logTimestamp || new Date(m.dt * 1000).toLocaleString("ko-KR")}</span>
                      <span>보관 기한: {Math.round(m.maxStorageTime / 3600)}시간</span>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
