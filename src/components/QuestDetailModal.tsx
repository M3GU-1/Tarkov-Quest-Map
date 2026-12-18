import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Check,
  CheckCircle2,
  Clock,
  ExternalLink,
  GitBranch,
  KeyRound,
  MapPin,
  Package,
  Target,
  X,
} from "lucide-react";
import type {
  MapConfigEntry,
  NeededItemMeta,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import { getTraderColor } from "../lib/colors";
import {
  collectPrerequisiteChainIds,
  formatCurrencyCount,
} from "../lib/neededItems";
import { getTaskObjectiveProgress } from "../lib/objectiveProgress";
import type { TaskProgressionMeta } from "../lib/questOrganization";

interface QuestDetailModalProps {
  task: TarkovTask | null;
  meta: TaskProgressionMeta | null;
  tasksById: Record<string, TarkovTask>;
  tradersById: Record<string, TraderInfo>;
  mapsConfig: Record<string, MapConfigEntry>;
  neededItemsById: Record<string, NeededItemMeta>;
  isActive: boolean;
  isCompleted: boolean;
  completedSet: Set<string>;
  completedObjectiveSet: Set<string>;
  canGoBack: boolean;
  onGoBack: () => void;
  onNavigateQuest: (taskId: string) => void;
  onClose: () => void;
  onToggleActiveQuest: (taskId: string) => void;
  onToggleCompletedQuest: (taskId: string) => void;
  onToggleObjective: (objectiveId: string) => void;
  onSetObjectivesCompleted: (objectiveIds: string[], completed: boolean) => void;
  onCompleteQuestWithPrereqs: (taskId: string) => void;
  onOpenMap: (mapKey: string, taskId: string) => void;
}

const OBJECTIVE_TYPE_LABELS: Record<string, string> = {
  giveItem: "아이템 제출",
  findItem: "아이템 획득",
  findQuestItem: "퀘스트 아이템 회수",
  giveQuestItem: "퀘스트 아이템 제출",
  plantItem: "아이템 설치",
  plantQuestItem: "퀘스트 아이템 설치",
  mark: "마커 설치",
  visit: "장소 방문",
  shoot: "처치",
  extract: "탈출",
  buildWeapon: "총기 개조",
  useItem: "아이템 사용",
  skill: "스킬",
  traderLevel: "상인 우호도",
  traderStanding: "상인 평판",
  sellItem: "아이템 판매",
  experience: "경험치",
  taskStatus: "퀘스트 상태",
};

function DetailThumb({
  localPath,
  remoteUrl,
  alt,
  size = 24,
}: {
  localPath?: string;
  remoteUrl?: string;
  alt: string;
  size?: number;
}) {
  const initialSrc = localPath
    ? localPath.startsWith("/")
      ? localPath
      : `/${localPath}`
    : remoteUrl || "";
  const [src, setSrc] = useState(initialSrc);

  useEffect(() => {
    setSrc(
      localPath
        ? localPath.startsWith("/")
          ? localPath
          : `/${localPath}`
        : remoteUrl || "",
    );
  }, [localPath, remoteUrl]);

  if (!src) return <Package size={Math.round(size * 0.7)} color="var(--text-2)" />;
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

export function QuestDetailModal({
  task,
  meta,
  tasksById,
  tradersById,
  mapsConfig,
  neededItemsById,
  isActive,
  isCompleted,
  completedSet,
  completedObjectiveSet,
  canGoBack,
  onGoBack,
  onNavigateQuest,
  onClose,
  onToggleActiveQuest,
  onToggleCompletedQuest,
  onToggleObjective,
  onSetObjectivesCompleted,
  onCompleteQuestWithPrereqs,
  onOpenMap,
}: QuestDetailModalProps) {
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setThumbFailed(false);
  }, [task?.id]);

  useEffect(() => {
    if (!task) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [task, onClose]);

  const uncompletedPrereqCnt = useMemo(() => {
    if (!task || isCompleted) return 0;
    const chain = collectPrerequisiteChainIds(task.id, tasksById);
    return chain.filter((pid) => pid !== task.id && !completedSet.has(pid)).length;
  }, [task, isCompleted, tasksById, completedSet]);

  const objProgress = useMemo(() => {
    if (!task) return null;
    return getTaskObjectiveProgress(task, completedObjectiveSet, isCompleted);
  }, [task, completedObjectiveSet, isCompleted]);

  if (!task) return null;

  const traderSlug =
    meta?.traderSlug ?? tradersById[task.traderId]?.normalizedName ?? task.traderNameEn;
  const traderColor = getTraderColor(traderSlug);

  const hasRelations =
    task.traderRequirements.length > 0 ||
    task.prerequisites.length > 0 ||
    task.unlocks.length > 0;

  const expReward = task.rewards?.experience ?? 0;
  const standingRewards = task.rewards?.traderStanding ?? [];
  const itemRewards = task.rewards?.items ?? [];
  const hasRewards =
    expReward > 0 || standingRewards.length > 0 || itemRewards.length > 0;

  return (
    <div
      className="modal-backdrop quest-detail-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`${task.nameKo} 퀘스트 세부 정보`}
    >
      <div
        className="modal-panel quest-detail-modal"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="quest-detail-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            {canGoBack && (
              <div style={{ marginBottom: 8 }}>
                <button type="button" className="text-btn" onClick={onGoBack}>
                  <ArrowLeft size={12} />
                  <span>이전 퀘스트</span>
                </button>
              </div>
            )}

            <div className="quest-detail-head-row">
              {task.taskImageLink && !thumbFailed && (
                <img
                  src={task.taskImageLink}
                  alt={task.nameKo}
                  className="quest-detail-thumb"
                  onError={() => setThumbFailed(true)}
                />
              )}

              <div className="quest-detail-titles">
                <div className="quest-detail-title-line">
                  <h2 className="quest-detail-title-ko">{task.nameKo}</h2>
                  {isCompleted ? (
                    <span className="quest-detail-status completed">완료됨</span>
                  ) : isActive ? (
                    <span className="quest-detail-status active">진행 중</span>
                  ) : null}
                </div>
                {task.nameKo !== task.nameEn && (
                  <div className="quest-detail-title-en">{task.nameEn}</div>
                )}

                <div className="quest-detail-meta-strip">
                  <span className="quest-detail-trader-pill">
                    <span
                      className="trader-dot"
                      style={{ background: traderColor }}
                    />
                    <span>{task.traderNameKo}</span>
                  </span>

                  {meta?.loyaltyLevel ? (
                    <span className={`quest-p-tag ll-${meta.loyaltyLevel}`}>
                      LL{meta.loyaltyLevel}
                    </span>
                  ) : meta?.reputationLabel ? (
                    <span className="quest-p-tag">{meta.reputationLabel}</span>
                  ) : null}

                  {task.minPlayerLevel > 0 && (
                    <span className="quest-p-tag">Lv.{task.minPlayerLevel}</span>
                  )}

                  {task.kappaRequired && (
                    <span className="quest-p-tag kappa">Kappa 필수</span>
                  )}

                  {task.lightkeeperRequired && (
                    <span className="quest-p-tag lightkeeper">등대지기 필수</span>
                  )}

                  {task.factionName && task.factionName !== "Any" && (
                    <span className="quest-p-tag">진영: {task.factionName}</span>
                  )}

                  {meta?.questlineId && meta.questlineTitleKo && (
                    <span className="quest-p-tag line-ref">
                      <GitBranch size={10} /> {meta.questlineTitleKo} (
                      {meta.questlineStepIndex}/{meta.questlineTotalCount})
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <button
            type="button"
            className="icon-btn-sm"
            onClick={onClose}
            aria-label="퀘스트 세부 정보 닫기"
          >
            <X size={16} />
          </button>
        </div>

        {/* Action Strip */}
        <div className="quest-detail-actions">
          <button
            type="button"
            className={`text-btn ${isCompleted ? "complete-action" : ""}`}
            onClick={() => onToggleCompletedQuest(task.id)}
          >
            <Check size={13} />
            <span>{isCompleted ? "완료 해제" : "완료 기록"}</span>
          </button>

          {!isCompleted && uncompletedPrereqCnt > 0 && (
            <button
              type="button"
              className="text-btn"
              onClick={() => onCompleteQuestWithPrereqs(task.id)}
            >
              <GitBranch size={12} />
              <span>선행 포함 완료 (+{uncompletedPrereqCnt})</span>
            </button>
          )}

          {!isCompleted && (
            <button
              type="button"
              className={`text-btn ${isActive ? "active-map-btn" : ""}`}
              onClick={() => onToggleActiveQuest(task.id)}
            >
              <CheckCircle2 size={12} />
              <span>{isActive ? "활성 해제" : "맵에 활성 추가"}</span>
            </button>
          )}

          {task.maps.map((mk) => (
            <button
              key={mk}
              type="button"
              className="text-btn map-jump-btn"
              onClick={() => onOpenMap(mk, task.id)}
              title={`${mapsConfig[mk]?.nameKo ?? mk} 지도로 이동`}
            >
              <MapPin size={12} />
              <span>{mapsConfig[mk]?.nameKo ?? mk} 맵 보기</span>
            </button>
          ))}

          {task.wikiLink && (
            <a
              href={task.wikiLink}
              target="_blank"
              rel="noreferrer"
              className="quest-detail-wiki-link"
            >
              <span>Wiki 공략</span>
              <ExternalLink size={11} />
            </a>
          )}
        </div>

        {/* Body */}
        <div className="quest-detail-body">
          {/* Section 1: Objectives */}
          <section className="quest-detail-section">
            <div className="quest-detail-section-head">
              <div className="quest-detail-section-title">
                <Target size={14} color="var(--accent-bright)" />
                <span>퀘스트 목표 ({task.objectives.length}개)</span>
                {objProgress && task.objectives.length > 0 && (
                  <span
                    className={`quest-obj-progress-pill ${objProgress.allRequiredDone ? "done" : ""}`}
                  >
                    완료 {objProgress.doneCount}/{objProgress.totalCount}
                  </span>
                )}
              </div>

              {!isCompleted && objProgress && objProgress.doneCount > 0 && (
                <button
                  type="button"
                  className="text-btn"
                  onClick={() =>
                    onSetObjectivesCompleted(
                      task.objectives.map((o) => o.id),
                      false,
                    )
                  }
                >
                  세부 체크 초기화
                </button>
              )}
            </div>

            {objProgress && task.objectives.length > 0 && (
              <div className="quest-detail-obj-bar" aria-label="세부 목표 진행률">
                <div
                  className="quest-detail-obj-fill"
                  style={{
                    width: `${Math.round((objProgress.doneCount / objProgress.totalCount) * 100)}%`,
                  }}
                />
              </div>
            )}

            {task.objectives.length === 0 ? (
              <div className="quest-detail-empty">등록된 세부 목표가 없습니다.</div>
            ) : (
              <>
                <div className="quest-obj-list">
                  {task.objectives.map((obj, idx) => {
                    const isObjDone = isCompleted || completedObjectiveSet.has(obj.id);
                    const typeLabel = OBJECTIVE_TYPE_LABELS[obj.type] ?? obj.type;
                    const cond = obj.conditions || {};
                    const count =
                      typeof cond.count === "number" && cond.count > 0 ? cond.count : 1;
                    const fir = Boolean(cond.foundInRaid);
                    const timeFrom =
                      typeof cond.timeFromHour === "number" ? cond.timeFromHour : 0;
                    const timeUntil =
                      typeof cond.timeUntilHour === "number" ? cond.timeUntilHour : 0;
                    const hasTimeWindow = timeFrom > 0 || timeUntil > 0;
                    const distObj = cond.distance as
                      | { value?: number; compareMethod?: string }
                      | number
                      | undefined;
                    const distVal =
                      typeof distObj === "number"
                        ? distObj
                        : typeof distObj === "object" &&
                            distObj !== null &&
                            typeof distObj.value === "number"
                          ? distObj.value
                          : 0;
                    const distCmp =
                      typeof distObj === "object" &&
                      distObj !== null &&
                      typeof distObj.compareMethod === "string"
                        ? distObj.compareMethod
                        : ">=";
                    const dogTagLevel =
                      typeof cond.dogTagLevel === "number" ? cond.dogTagLevel : 0;

                    const itemIds = obj.itemIds || [];
                    const flatReqKeys = (obj.requiredKeys || []).flat();
                    const showCountPill =
                      count > 1 ||
                      obj.type === "giveItem" ||
                      obj.type === "findItem" ||
                      obj.type === "shoot" ||
                      obj.type === "plantItem";

                    return (
                      <div
                        key={obj.id || idx}
                        className={`quest-obj-card ${obj.optional ? "optional" : ""} ${isObjDone ? "is-done" : ""}`}
                      >
                        <div className="quest-obj-head">
                          <button
                            type="button"
                            className={`obj-check-btn ${isObjDone ? "checked" : ""}`}
                            disabled={isCompleted}
                            aria-pressed={isObjDone}
                            onClick={() => onToggleObjective(obj.id)}
                            title={
                              isCompleted
                                ? "전체 퀘스트 완료 상태입니다"
                                : isObjDone
                                  ? "세부 목표 완료 해제"
                                  : "세부 목표 완료 체크"
                            }
                            aria-label={`${obj.descriptionKo || obj.descriptionEn} 완료 체크`}
                          >
                            <Check size={11} />
                          </button>
                          <span className="quest-obj-type-pill">{typeLabel}</span>
                        {obj.optional && (
                          <span className="quest-p-tag">선택</span>
                        )}
                        {obj.maps.map((m) => (
                          <span key={m.id} className="quest-p-tag map">
                            <MapPin size={9} /> {m.nameKo || mapsConfig[m.canonicalMapKey]?.nameKo || m.nameEn}
                          </span>
                        ))}
                        {obj.coordinates.length > 0 && (
                          <span className="quest-p-tag coords">
                            좌표 {obj.coordinates.length}개
                          </span>
                        )}
                        {showCountPill && (
                          <span className="quest-p-tag count">×{count}</span>
                        )}
                        {fir && <span className="fir-tag-xs">FIR</span>}
                        {hasTimeWindow && (
                          <span className="quest-p-tag">
                            <Clock size={9} /> {timeFrom}:00 ~ {timeUntil}:00
                          </span>
                        )}
                        {distVal > 0 && (
                          <span className="quest-p-tag">
                            거리 {distCmp} {distVal}m
                          </span>
                        )}
                        {dogTagLevel > 0 && (
                          <span className="quest-p-tag">인식표 Lv.{dogTagLevel}+</span>
                        )}
                      </div>

                      <div className="quest-obj-desc">
                        {obj.descriptionKo || obj.descriptionEn}
                      </div>

                      {(itemIds.length > 0 ||
                        obj.questItem ||
                        obj.markerItem ||
                        flatReqKeys.length > 0) && (
                        <div className="quest-obj-items">
                          {itemIds.length === 1 &&
                            (() => {
                              const iid = itemIds[0];
                              const metaItem = neededItemsById[iid];
                              return (
                                <span className="mini-req-chip">
                                  <DetailThumb
                                    localPath={metaItem?.localIconPath}
                                    remoteUrl={metaItem?.iconLink}
                                    alt={metaItem?.nameKo ?? iid}
                                    size={20}
                                  />
                                  <span>
                                    {metaItem?.nameKo ?? iid}{" "}
                                    {metaItem?.isCurrency
                                      ? formatCurrencyCount(count, metaItem.id)
                                      : `×${count}`}
                                  </span>
                                  {fir && <span className="fir-tag-xs">FIR</span>}
                                </span>
                              );
                            })()}

                          {itemIds.length > 1 && (
                            <>
                              {itemIds.slice(0, 6).map((iid) => {
                                const metaItem = neededItemsById[iid];
                                return (
                                  <span key={iid} className="mini-req-chip">
                                    <DetailThumb
                                      localPath={metaItem?.localIconPath}
                                      remoteUrl={metaItem?.iconLink}
                                      alt={metaItem?.nameKo ?? iid}
                                      size={18}
                                    />
                                    <span>{metaItem?.shortNameKo ?? iid}</span>
                                  </span>
                                );
                              })}
                              <span className="mini-req-more">
                                ({itemIds.length}종 중 택1 · ×{count})
                              </span>
                            </>
                          )}

                          {obj.questItem && (
                            <span className="mini-req-chip quest-special-item">
                              <DetailThumb
                                remoteUrl={obj.questItem.iconLink}
                                alt={obj.questItem.nameKo}
                                size={20}
                              />
                              <span>퀘스트 아이템: {obj.questItem.nameKo}</span>
                            </span>
                          )}

                          {obj.markerItem && (
                            <span className="mini-req-chip">
                              <DetailThumb
                                localPath={neededItemsById[obj.markerItem.id]?.localIconPath}
                                remoteUrl={
                                  neededItemsById[obj.markerItem.id]?.iconLink ??
                                  obj.markerItem.iconLink
                                }
                                alt={obj.markerItem.nameKo}
                                size={20}
                              />
                              <span>
                                {neededItemsById[obj.markerItem.id]?.nameKo ??
                                  obj.markerItem.nameKo}{" "}
                                ×{count}
                              </span>
                            </span>
                          )}

                          {flatReqKeys.map((rk) => (
                            <span key={rk.id} className="mini-req-chip key">
                              <KeyRound size={11} color="var(--accent-bright)" />
                              <span>{rk.shortNameKo || rk.nameKo}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
                </div>

                {!isCompleted && objProgress && objProgress.allRequiredDone && (
                  <div className="quest-detail-complete-banner">
                    <span>모든 필수 목표를 완료했습니다!</span>
                    <button
                      type="button"
                      className="hud-pill-btn accent"
                      onClick={() => onToggleCompletedQuest(task.id)}
                    >
                      <CheckCircle2 size={14} />
                      <span>퀘스트 전체 완료 처리</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </section>

          {/* Section 2: Needed Keys */}
          {task.neededKeys.length > 0 && (
            <section className="quest-detail-section">
              <div className="quest-detail-section-title">
                <KeyRound size={14} color="var(--accent-bright)" />
                <span>필요 열쇠</span>
              </div>

              <div className="quest-obj-items">
                {task.neededKeys.flatMap((nk) =>
                  nk.keys.map((k) => {
                    const mapKo =
                      (nk.canonicalMapKey && mapsConfig[nk.canonicalMapKey]?.nameKo) ||
                      nk.mapNormalizedName ||
                      "";
                    return (
                      <span
                        key={`${nk.mapId}:${k.id}`}
                        className="mini-req-chip"
                        title={k.nameEn}
                      >
                        <DetailThumb
                          localPath={neededItemsById[k.id]?.localIconPath}
                          remoteUrl={k.iconLink}
                          alt={k.nameKo}
                          size={20}
                        />
                        <span>
                          {k.nameKo}
                          {mapKo ? ` (${mapKo})` : ""}
                          {k.lockLocations.length > 0
                            ? ` · 문 ${k.lockLocations.length}곳`
                            : ""}
                        </span>
                      </span>
                    );
                  }),
                )}
              </div>
            </section>
          )}

          {/* Section 3: Requirements & Quest Chain Links */}
          {hasRelations && (
            <section className="quest-detail-section">
              <div className="quest-detail-section-title">
                <GitBranch size={14} color="var(--pmc)" />
                <span>해금 조건 · 선행 / 후속 퀘스트</span>
              </div>

              {task.traderRequirements.length > 0 && (
                <div className="quest-link-group">
                  <div className="quest-link-label">상인 조건</div>
                  <div className="quest-link-row">
                    {task.traderRequirements.map((tr, i) => (
                      <span key={`${tr.traderId}:${i}`} className="quest-p-tag">
                        {tr.traderNameKo}{" "}
                        {tr.requirementType === "level"
                          ? `LL${tr.value}`
                          : `평판 ${tr.compareMethod} ${tr.value}`}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {task.prerequisites.length > 0 && (
                <div className="quest-link-group">
                  <div className="quest-link-label">
                    선행 퀘스트 ({task.prerequisites.length})
                  </div>
                  <div className="quest-link-row">
                    {task.prerequisites.map((p) => {
                      const linked = tasksById[p.taskId];
                      const done = completedSet.has(p.taskId);
                      const slug = linked
                        ? tradersById[linked.traderId]?.normalizedName ??
                          linked.traderNameEn
                        : undefined;
                      return (
                        <button
                          key={p.taskId}
                          type="button"
                          className={`quest-link-pill ${done ? "completed" : ""}`}
                          disabled={!linked}
                          onClick={() => linked && onNavigateQuest(p.taskId)}
                          title={linked ? `${p.nameKo} 세부 정보 보기` : p.nameKo}
                        >
                          {done && <Check size={11} color="var(--pmc)" />}
                          <span
                            className="trader-dot"
                            style={{ background: getTraderColor(slug) }}
                          />
                          <span>{p.nameKo}</span>
                          {linked && (
                            <span className="quest-link-trader">
                              ({linked.traderNameKo})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {task.unlocks.length > 0 && (
                <div className="quest-link-group">
                  <div className="quest-link-label">
                    완료 시 해금 ({task.unlocks.length})
                  </div>
                  <div className="quest-link-row">
                    {task.unlocks.map((u) => {
                      const linked = tasksById[u.taskId];
                      const done = completedSet.has(u.taskId);
                      const slug = linked
                        ? tradersById[linked.traderId]?.normalizedName ??
                          linked.traderNameEn
                        : undefined;
                      return (
                        <button
                          key={u.taskId}
                          type="button"
                          className={`quest-link-pill ${done ? "completed" : ""}`}
                          disabled={!linked}
                          onClick={() => linked && onNavigateQuest(u.taskId)}
                          title={linked ? `${u.nameKo} 세부 정보 보기` : u.nameKo}
                        >
                          <ArrowRight size={11} color="var(--text-2)" />
                          <span
                            className="trader-dot"
                            style={{ background: getTraderColor(slug) }}
                          />
                          <span>{u.nameKo}</span>
                          {linked && (
                            <span className="quest-link-trader">
                              ({linked.traderNameKo})
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* Section 4: Completion Rewards */}
          {hasRewards && (
            <section className="quest-detail-section">
              <div className="quest-detail-section-title">
                <Award size={14} color="var(--accent-bright)" />
                <span>완료 보상</span>
              </div>

              <div className="quest-reward-grid">
                {expReward > 0 && (
                  <span className="mini-req-chip exp">
                    <strong>+{expReward.toLocaleString("ko-KR")} EXP</strong>
                  </span>
                )}

                {standingRewards.map((s, idx) => (
                  <span
                    key={`${s.traderId}:${idx}`}
                    className={`standing-pill ${s.standing >= 0 ? "pos" : "neg"}`}
                  >
                    {s.traderNameKo || s.traderNameEn}{" "}
                    {s.standing >= 0 ? `+${s.standing}` : s.standing}
                  </span>
                ))}

                {itemRewards.map((ri, idx) => {
                  const itemId = ri.item.id;
                  const metaItem = neededItemsById[itemId];
                  return (
                    <span
                      key={`${itemId}:${idx}`}
                      className="mini-req-chip"
                      title={ri.item.nameEn}
                    >
                      <DetailThumb
                        localPath={metaItem?.localIconPath}
                        remoteUrl={metaItem?.iconLink ?? ri.item.iconLink}
                        alt={ri.item.nameKo}
                        size={20}
                      />
                      <span>
                        {ri.item.shortNameKo || ri.item.nameKo}{" "}
                        {metaItem?.isCurrency
                          ? formatCurrencyCount(ri.count, metaItem.id)
                          : `×${ri.count.toLocaleString("ko-KR")}`}
                      </span>
                    </span>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
