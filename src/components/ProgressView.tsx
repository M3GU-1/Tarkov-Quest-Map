import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  GitBranch,
  Home,
  ListChecks,
  MapPin,
  Package,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import type {
  HideoutStationSpec,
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
import {
  isSubmissionQuest,
  organizeQuests,
  type LoyaltyLevel,
  type TraderQuestSection,
} from "../lib/questOrganization";
import { matchesKoreanQuery } from "../lib/search";

interface ProgressViewProps {
  initialTab?: "quests" | "hideout";
  tasks: TarkovTask[];
  tasksById: Record<string, TarkovTask>;
  traders: TraderInfo[];
  tradersById: Record<string, TraderInfo>;
  mapsConfig: Record<string, MapConfigEntry>;
  hideoutStations: HideoutStationSpec[];
  neededItemsById: Record<string, NeededItemMeta>;
  activeQuestIds: string[];
  completedQuestIds: string[];
  hideoutLevels: Record<string, number>;
  onToggleActiveQuest: (taskId: string) => void;
  onToggleCompletedQuest: (taskId: string) => void;
  onCompleteQuestWithPrereqs: (taskId: string) => void;
  onCompleteQuestIds: (taskIds: string[]) => void;
  onResetCompletedQuests: () => void;
  onSetHideoutLevel: (stationId: string, level: number) => void;
  onResetHideoutLevels: () => void;
  onOpenQuestDetail: (taskId: string) => void;
  onOpenQuestLogSettings: () => void;
}

type QuestStatusFilter = "all" | "incomplete" | "active" | "completed";
type LoyaltyFilter = "all" | "1" | "2" | "3" | "4";

interface TaskItemSummaryChip {
  key: string;
  meta: NeededItemMeta | null;
  label: string;
  count: number;
  fir: boolean;
  kind: string;
  isChoice?: boolean;
}

type FilteredDisplayEntry =
  | {
      kind: "questline";
      id: string;
      titleKo: string;
      visibleTasks: TarkovTask[];
      allTasks: TarkovTask[];
      anchorLoyaltyLevel: LoyaltyLevel | null;
      maxLoyaltyLevel: LoyaltyLevel | null;
    }
  | {
      kind: "solo";
      id: string;
      task: TarkovTask;
      filteredFromLine: {
        titleKo: string;
        step: number;
        total: number;
      } | null;
    };

interface FilteredTierBucket {
  tierKey: string;
  loyaltyLevel: LoyaltyLevel | null;
  labelKo: string;
  entries: FilteredDisplayEntry[];
  visibleTasks: TarkovTask[];
}

interface FilteredTraderSection {
  section: TraderQuestSection;
  tiers: FilteredTierBucket[];
  visibleTaskCount: number;
  totalTaskCount: number;
  completedCount: number;
}

function MiniIcon({
  localPath,
  remoteUrl,
  alt,
  size = 22,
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
      }}
    />
  );
}

export function ProgressView({
  initialTab = "quests",
  tasks,
  tasksById,
  traders,
  tradersById,
  mapsConfig,
  hideoutStations,
  neededItemsById,
  activeQuestIds,
  completedQuestIds,
  hideoutLevels,
  onToggleActiveQuest,
  onToggleCompletedQuest,
  onCompleteQuestWithPrereqs,
  onCompleteQuestIds,
  onResetCompletedQuests,
  onSetHideoutLevel,
  onResetHideoutLevels,
  onOpenQuestDetail,
  onOpenQuestLogSettings,
}: ProgressViewProps) {
  const [tab, setTab] = useState<"quests" | "hideout">(initialTab);
  const [questQuery, setQuestQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<QuestStatusFilter>("all");
  const [loyaltyFilter, setLoyaltyFilter] = useState<LoyaltyFilter>("all");
  const [submissionOnly, setSubmissionOnly] = useState(false);
  const [kappaOnly, setKappaOnly] = useState(false);
  const [confirmResetQuests, setConfirmResetQuests] = useState(false);

  // Default: all trader accordions collapsed cleanly so traders are browsed first
  const [expandedTraderIds, setExpandedTraderIds] = useState<Set<string>>(() => new Set());
  const [searchCollapsedTraderIds, setSearchCollapsedTraderIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [collapsedLineIds, setCollapsedLineIds] = useState<Set<string>>(() => new Set());

  const [hideoutQuery, setHideoutQuery] = useState("");
  const [confirmResetHideout, setConfirmResetHideout] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    setSearchCollapsedTraderIds(new Set());
  }, [questQuery]);

  const activeSet = useMemo(() => new Set(activeQuestIds), [activeQuestIds]);
  const completedSet = useMemo(() => new Set(completedQuestIds), [completedQuestIds]);

  const organization = useMemo(
    () => organizeQuests(tasks, tasksById, traders, tradersById),
    [tasks, tasksById, traders, tradersById],
  );

  const prereqChainIdsByTaskId = useMemo(() => {
    const rec: Record<string, string[]> = {};
    for (const t of tasks) {
      rec[t.id] = collectPrerequisiteChainIds(t.id, tasksById);
    }
    return rec;
  }, [tasks, tasksById]);

  const submissionQuestCount = useMemo(
    () =>
      tasks.filter(
        (t) => organization.metaByTaskId[t.id]?.isSubmission ?? isSubmissionQuest(t),
      ).length,
    [tasks, organization.metaByTaskId],
  );

  // Precompute concise hand-in/plant/marker items + search keywords per task
  const { taskItemSummaries, taskSearchItemNames } = useMemo(() => {
    const chipsByTask: Record<string, TaskItemSummaryChip[]> = {};
    const namesByTask: Record<string, string[]> = {};

    for (const t of tasks) {
      const chips: TaskItemSummaryChip[] = [];
      const searchNames: string[] = [];

      for (let idx = 0; idx < t.objectives.length; idx++) {
        const obj = t.objectives[idx];
        const cond = obj.conditions || {};
        const count = typeof cond.count === "number" && cond.count > 0 ? cond.count : 1;
        const fir = Boolean(cond.foundInRaid);
        const ids = obj.itemIds || [];

        for (const iid of ids) {
          const itemMeta = neededItemsById[iid];
          if (itemMeta) {
            searchNames.push(itemMeta.nameKo, itemMeta.nameEn);
          }
        }

        if (obj.type === "giveItem" || obj.type === "plantItem") {
          const kind = obj.type === "giveItem" ? "제출" : "설치";
          if (ids.length === 1 && neededItemsById[ids[0]]) {
            const meta = neededItemsById[ids[0]];
            chips.push({
              key: `${obj.id || idx}:${meta.id}`,
              meta,
              label: meta.shortNameKo,
              count,
              fir,
              kind,
            });
          } else if (ids.length > 1) {
            chips.push({
              key: `${obj.id || idx}:choice`,
              meta: null,
              label: `선택 아이템 (${ids.length}종 중)`,
              count,
              fir,
              kind,
              isChoice: true,
            });
          } else if (obj.type === "giveItem") {
            chips.push({
              key: `${obj.id || idx}:fallback`,
              meta: null,
              label: obj.descriptionKo || "아이템",
              count,
              fir,
              kind,
            });
          }
        } else if (obj.type === "mark" && obj.markerItem?.id && neededItemsById[obj.markerItem.id]) {
          const meta = neededItemsById[obj.markerItem.id];
          searchNames.push(meta.nameKo, meta.nameEn);
          chips.push({
            key: `${obj.id || idx}:mark`,
            meta,
            label: meta.shortNameKo,
            count,
            fir: false,
            kind: "마커",
          });
        }
      }

      chipsByTask[t.id] = chips;
      namesByTask[t.id] = searchNames;
    }

    return {
      taskItemSummaries: chipsByTask,
      taskSearchItemNames: namesByTask,
    };
  }, [tasks, neededItemsById]);

  const totalKappa = useMemo(() => tasks.filter((t) => t.kappaRequired).length, [tasks]);
  const completedKappa = useMemo(
    () => tasks.filter((t) => t.kappaRequired && completedSet.has(t.id)).length,
    [tasks, completedSet],
  );

  const hasActiveFilters =
    questQuery.trim().length > 0 ||
    statusFilter !== "all" ||
    loyaltyFilter !== "all" ||
    submissionOnly ||
    kappaOnly;

  const isSearching = questQuery.trim().length > 0;

  const filteredData = useMemo(() => {
    const targetLl = loyaltyFilter === "all" ? null : (Number(loyaltyFilter) as LoyaltyLevel);
    const trimmedQuery = questQuery.trim();

    const matchesTask = (task: TarkovTask): boolean => {
      const meta = organization.metaByTaskId[task.id];
      if (targetLl !== null && meta?.loyaltyLevel !== targetLl) return false;
      if (submissionOnly && !(meta?.isSubmission ?? isSubmissionQuest(task))) return false;
      if (kappaOnly && !task.kappaRequired) return false;

      const isCompleted = completedSet.has(task.id);
      const isActive = activeSet.has(task.id);
      if (statusFilter === "completed" && !isCompleted) return false;
      if (statusFilter === "incomplete" && isCompleted) return false;
      if (statusFilter === "active" && !isActive) return false;

      if (trimmedQuery) {
        const matched = matchesKoreanQuery(trimmedQuery, [
          task.nameKo,
          task.nameEn,
          task.traderNameKo,
          task.traderNameEn,
          meta?.questlineTitleKo ?? undefined,
          ...(taskSearchItemNames[task.id] ?? []),
        ]);
        if (!matched) return false;
      }

      return true;
    };

    const sections: FilteredTraderSection[] = [];
    let totalMatchingTasks = 0;

    for (const sec of organization.traderSections) {
      let completedCount = 0;
      for (const t of sec.tasks) {
        if (completedSet.has(t.id)) completedCount += 1;
      }

      // If filtering by a specific Loyalty Level on a loyalty trader, show all
      // matching quests under a single selected-LL bucket instead of stale anchor-LL headers.
      if (targetLl !== null) {
        if (!sec.isLoyaltyTrader) continue;

        const matchingEntries: FilteredDisplayEntry[] = [];
        const visibleTasks: TarkovTask[] = [];
        for (const tier of sec.tiers) {
          for (const entry of tier.entries) {
            const matched = entry.tasks.filter(matchesTask);
            if (matched.length === 0) continue;
            visibleTasks.push(...matched);

            if (entry.kind === "questline" && matched.length >= 2) {
              matchingEntries.push({
                kind: "questline",
                id: entry.id,
                titleKo: entry.titleKo,
                visibleTasks: matched,
                allTasks: entry.tasks,
                anchorLoyaltyLevel: targetLl,
                maxLoyaltyLevel: targetLl,
              });
            } else {
              const single = matched[0];
              const meta = organization.metaByTaskId[single.id];
              matchingEntries.push({
                kind: "solo",
                id: `${entry.id}:${single.id}`,
                task: single,
                filteredFromLine:
                  entry.kind === "questline"
                    ? {
                        titleKo: entry.titleKo,
                        step: meta?.questlineStepIndex ?? 1,
                        total: entry.tasks.length,
                      }
                    : null,
              });
            }
          }
        }

        if (visibleTasks.length === 0) continue;
        totalMatchingTasks += visibleTasks.length;

        sections.push({
          section: sec,
          tiers: [
            {
              tierKey: `ll-${targetLl}`,
              loyaltyLevel: targetLl,
              labelKo: `우호도 ${targetLl}레벨`,
              entries: matchingEntries,
              visibleTasks,
            },
          ],
          visibleTaskCount: visibleTasks.length,
          totalTaskCount: sec.tasks.length,
          completedCount,
        });
        continue;
      }

      const tiersOut: FilteredTierBucket[] = [];
      let secVisibleCount = 0;

      for (const tier of sec.tiers) {
        const entriesOut: FilteredDisplayEntry[] = [];
        const tierVisibleTasks: TarkovTask[] = [];

        for (const entry of tier.entries) {
          if (entry.kind === "solo") {
            const task = entry.tasks[0];
            if (matchesTask(task)) {
              entriesOut.push({
                kind: "solo",
                id: entry.id,
                task,
                filteredFromLine: null,
              });
              tierVisibleTasks.push(task);
            }
          } else {
            const matched = entry.tasks.filter(matchesTask);
            if (matched.length === 0) continue;
            tierVisibleTasks.push(...matched);

            if (matched.length >= 2) {
              entriesOut.push({
                kind: "questline",
                id: entry.id,
                titleKo: entry.titleKo,
                visibleTasks: matched,
                allTasks: entry.tasks,
                anchorLoyaltyLevel: entry.anchorLoyaltyLevel,
                maxLoyaltyLevel: entry.maxLoyaltyLevel,
              });
            } else {
              const single = matched[0];
              const meta = organization.metaByTaskId[single.id];
              entriesOut.push({
                kind: "solo",
                id: `${entry.id}:${single.id}`,
                task: single,
                filteredFromLine: {
                  titleKo: entry.titleKo,
                  step: meta?.questlineStepIndex ?? 1,
                  total: entry.tasks.length,
                },
              });
            }
          }
        }

        if (tierVisibleTasks.length === 0) continue;
        secVisibleCount += tierVisibleTasks.length;
        tiersOut.push({
          tierKey: tier.tierKey,
          loyaltyLevel: tier.loyaltyLevel,
          labelKo: tier.labelKo,
          entries: entriesOut,
          visibleTasks: tierVisibleTasks,
        });
      }

      if (secVisibleCount === 0) continue;
      totalMatchingTasks += secVisibleCount;

      sections.push({
        section: sec,
        tiers: tiersOut,
        visibleTaskCount: secVisibleCount,
        totalTaskCount: sec.tasks.length,
        completedCount,
      });
    }

    return { sections, totalMatchingTasks };
  }, [
    organization,
    loyaltyFilter,
    questQuery,
    submissionOnly,
    kappaOnly,
    completedSet,
    activeSet,
    statusFilter,
    taskSearchItemNames,
  ]);

  const isTraderExpanded = useCallback(
    (traderId: string) =>
      isSearching
        ? !searchCollapsedTraderIds.has(traderId)
        : expandedTraderIds.has(traderId),
    [isSearching, searchCollapsedTraderIds, expandedTraderIds],
  );

  const toggleTrader = useCallback(
    (traderId: string) => {
      if (isSearching) {
        setSearchCollapsedTraderIds((prev) => {
          const next = new Set(prev);
          if (next.has(traderId)) next.delete(traderId);
          else next.add(traderId);
          return next;
        });
      } else {
        setExpandedTraderIds((prev) => {
          const next = new Set(prev);
          if (next.has(traderId)) next.delete(traderId);
          else next.add(traderId);
          return next;
        });
      }
    },
    [isSearching],
  );

  const expandAllTraders = useCallback(() => {
    if (isSearching) {
      setSearchCollapsedTraderIds(new Set());
    } else {
      setExpandedTraderIds(
        new Set(filteredData.sections.map((s) => s.section.trader.id)),
      );
    }
  }, [isSearching, filteredData.sections]);

  const collapseAllTraders = useCallback(() => {
    const allIds = filteredData.sections.map((s) => s.section.trader.id);
    if (isSearching) {
      setSearchCollapsedTraderIds(new Set(allIds));
    } else {
      setExpandedTraderIds(new Set());
    }
  }, [isSearching, filteredData.sections]);

  const toggleLineCollapse = useCallback((lineId: string) => {
    setCollapsedLineIds((prev) => {
      const next = new Set(prev);
      if (next.has(lineId)) next.delete(lineId);
      else next.add(lineId);
      return next;
    });
  }, []);

  // Hideout overall stats & filtered stations
  const hideoutProgress = useMemo(() => {
    let total = 0;
    let built = 0;
    for (const st of hideoutStations) {
      total += st.maxLevel;
      built += Math.min(st.maxLevel, hideoutLevels[st.id] ?? 0);
    }
    return { total, built };
  }, [hideoutStations, hideoutLevels]);

  const filteredStations = useMemo(() => {
    if (!hideoutQuery.trim()) return hideoutStations;
    return hideoutStations.filter((st) => {
      const reqNames = st.levels.flatMap((l) =>
        l.itemRequirements.flatMap((r) => {
          const meta = neededItemsById[r.itemId];
          return meta ? [meta.nameKo, meta.nameEn] : [];
        }),
      );
      return matchesKoreanQuery(hideoutQuery, [st.nameKo, st.nameEn, ...reqNames]);
    });
  }, [hideoutStations, hideoutQuery, neededItemsById]);

  const stashStation = useMemo(
    () => hideoutStations.find((s) => s.normalizedName === "stash"),
    [hideoutStations],
  );

  const questPct =
    tasks.length > 0 ? Math.round((completedSet.size / tasks.length) * 1000) / 10 : 0;
  const hideoutPct =
    hideoutProgress.total > 0
      ? Math.round((hideoutProgress.built / hideoutProgress.total) * 1000) / 10
      : 0;

  const renderQuestRow = (
    task: TarkovTask,
    opts?: {
      stepNumber?: number;
      filteredFromLine?: { titleKo: string; step: number; total: number } | null;
    },
  ) => {
    const isCompleted = completedSet.has(task.id);
    const isActive = activeSet.has(task.id);
    const meta = organization.metaByTaskId[task.id];
    const reqItems = taskItemSummaries[task.id] ?? [];
    const prereqChain = !isCompleted ? prereqChainIdsByTaskId[task.id] ?? [] : [];
    const uncompletedPrereqCnt = prereqChain.filter(
      (pid) => pid !== task.id && !completedSet.has(pid),
    ).length;
    const isInsideLine = Boolean(opts?.stepNumber);

    const crossTitle =
      meta?.crossTraderPrereqs
        .map((c) => `[${c.traderNameKo}] ${c.nameKo}`)
        .join(", ") ?? "";

    return (
      <div
        key={task.id}
        className={`${isInsideLine ? "questline-step-row" : "quest-progress-row"} ${
          isCompleted ? "completed" : ""
        }`}
      >
        <button
          type="button"
          className={`quest-check-btn ${isCompleted ? "checked" : ""}`}
          onClick={() => onToggleCompletedQuest(task.id)}
          aria-label={isCompleted ? `${task.nameKo} 완료 해제` : `${task.nameKo} 완료`}
          title={isCompleted ? "클릭하여 미완료로 되돌리기" : "클릭하여 완료 기록"}
        >
          {isCompleted && <Check size={14} />}
        </button>

        <div className="quest-progress-main">
          <div className="quest-progress-title-line">
            {opts?.stepNumber !== undefined && (
              <span className="questline-step-num" title={`퀘스트라인 ${opts.stepNumber}단계`}>
                {opts.stepNumber}
              </span>
            )}
            <span
              className="trader-dot"
              style={{
                background: getTraderColor(meta?.traderSlug ?? task.traderNameEn),
              }}
            />
            <button
              type="button"
              className="quest-name-link"
              onClick={() => onOpenQuestDetail(task.id)}
              title="클릭하여 퀘스트 세부 내용 보기"
            >
              {task.nameKo}
            </button>
            {task.nameKo !== task.nameEn && (
              <span className="quest-p-en">{task.nameEn}</span>
            )}

            {meta?.loyaltyLevel ? (
              <span className={`quest-p-tag ll-${meta.loyaltyLevel}`}>
                LL{meta.loyaltyLevel}
              </span>
            ) : meta?.reputationLabel ? (
              <span className="quest-p-tag">{meta.reputationLabel}</span>
            ) : null}

            {!isInsideLine && meta?.loyaltyLevel !== null && meta?.loyaltyLevel !== undefined && (
              <span className="quest-p-tag step">
                {meta.unlockStep === 0
                  ? meta.isGroundZeroStarter
                    ? "스타터 · 초기"
                    : "초기"
                  : `해금 ${meta.unlockStep}단계`}
              </span>
            )}

            {task.minPlayerLevel > 0 && (
              <span className="quest-p-tag">Lv.{task.minPlayerLevel}</span>
            )}

            {task.kappaRequired && <span className="quest-p-tag kappa">Kappa</span>}

            {meta?.isSubmission && (
              <span className="quest-p-tag submit">
                <Package size={10} /> 제출
              </span>
            )}

            {opts?.filteredFromLine && (
              <span className="quest-p-tag line-ref" title="퀘스트라인 단계">
                <GitBranch size={10} /> {opts.filteredFromLine.titleKo} ({opts.filteredFromLine.step}/
                {opts.filteredFromLine.total})
              </span>
            )}

            {meta && meta.crossTraderPrereqs.length > 0 && (
              <span className="quest-p-tag prereq" title={`타 상인 선행: ${crossTitle}`}>
                타 상인 선행: {meta.crossTraderPrereqs[0].traderNameKo}
                {meta.crossTraderPrereqs.length > 1
                  ? ` 외 ${meta.crossTraderPrereqs.length - 1}`
                  : ""}
              </span>
            )}

            {task.maps.slice(0, 2).map((mk) => (
              <span key={mk} className="quest-p-tag map">
                <MapPin size={9} /> {mapsConfig[mk]?.nameKo ?? mk}
              </span>
            ))}
          </div>

          {reqItems.length > 0 && (
            <div className="quest-p-items">
              {reqItems.slice(0, 6).map((ri) => (
                <span
                  key={ri.key}
                  className="mini-req-chip"
                  title={`${ri.label} (${ri.kind})`}
                >
                  {ri.meta ? (
                    <MiniIcon
                      localPath={ri.meta.localIconPath}
                      remoteUrl={ri.meta.iconLink}
                      alt={ri.meta.nameKo}
                      size={18}
                    />
                  ) : (
                    <Package size={13} color="var(--text-1)" />
                  )}
                  <span>
                    {ri.label}{" "}
                    {ri.meta?.isCurrency
                      ? formatCurrencyCount(ri.count, ri.meta.id)
                      : `×${ri.count}`}
                  </span>
                  {ri.fir && <span className="fir-tag-xs">FIR</span>}
                </span>
              ))}
              {reqItems.length > 6 && (
                <span className="mini-req-more">+{reqItems.length - 6}</span>
              )}
            </div>
          )}
        </div>

        <div className="quest-progress-actions">
          {!isCompleted && uncompletedPrereqCnt > 0 && (
            <button
              type="button"
              className="text-btn"
              onClick={() => onCompleteQuestWithPrereqs(task.id)}
              title="이 퀘스트와 선행 퀘스트를 한 번에 완료 처리"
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
              title={isActive ? "활성(맵 표시) 해제" : "내 활성 퀘스트에 추가"}
            >
              <CheckCircle2 size={12} />
              <span>{isActive ? "진행 중" : "맵 표시"}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <main className="selector-page progress-page">
      <div className="selector-inner">
        <div className="progress-subtabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "quests"}
            className={`progress-subtab-btn ${tab === "quests" ? "active" : ""}`}
            onClick={() => setTab("quests")}
          >
            <ListChecks size={15} />
            <span>퀘스트 완료 기록</span>
            <span className="nav-sub-pill">
              {completedSet.size}/{tasks.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={tab === "hideout"}
            className={`progress-subtab-btn ${tab === "hideout" ? "active" : ""}`}
            onClick={() => setTab("hideout")}
          >
            <Home size={15} />
            <span>하이드아웃 시설 레벨</span>
            <span className="nav-sub-pill">
              {hideoutProgress.built}/{hideoutProgress.total}
            </span>
          </button>
        </div>

        {tab === "quests" ? (
          <div className="progress-panel-stack">
            <section className="progress-header-card">
              <div className="progress-header-top">
                <div>
                  <strong style={{ fontSize: 15 }}>전체 퀘스트 진행률</strong>
                  <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                    상인 우호도·초기 순서 및 퀘스트라인별로 정리됩니다. 완료 처리 시{" "}
                    <strong>필요 아이템</strong> 탭의 제출·설치 수량에서 즉시 제외됩니다.
                  </div>
                </div>
                <div className="progress-nums">
                  <span>
                    전체 <strong>{completedSet.size}</strong> / {tasks.length} ({questPct}%)
                  </span>
                  <span style={{ color: "var(--accent-bright)" }}>
                    카파 <strong>{completedKappa}</strong> / {totalKappa}
                  </span>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={onOpenQuestLogSettings}
                    title="타르코프 로컬 로그 폴더 스캔 · 자동 동기화 설정"
                  >
                    <RotateCcw size={12} />
                    <span>EFT 로그 동기화</span>
                  </button>
                </div>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill"
                  style={{ width: `${Math.min(100, questPct)}%` }}
                />
              </div>
            </section>

            <section className="needed-toolbar">
              <div className="needed-toolbar-top">
                <div className="search-input-wrap" style={{ flex: 1, minWidth: 230 }}>
                  <Search size={16} color="var(--text-2)" />
                  <input
                    type="text"
                    className="search-input"
                    aria-label="퀘스트 완료 검색"
                    placeholder="퀘스트명, 퀘스트라인, 상인, 제출 아이템 검색 (한글 / 영문 / 초성)..."
                    value={questQuery}
                    onChange={(e) => setQuestQuery(e.target.value)}
                  />
                  {questQuery && (
                    <button
                      type="button"
                      className="icon-btn-sm"
                      onClick={() => setQuestQuery("")}
                      aria-label="검색어 지우기"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>
              </div>

              <div className="needed-toolbar-bottom">
                <div className="filter-pill-group">
                  {(
                    [
                      ["all", "전체"],
                      ["incomplete", "미완료"],
                      ["active", "활성 (맵 표시)"],
                      ["completed", "완료됨"],
                    ] as [QuestStatusFilter, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`toggle-pill ${statusFilter === val ? "active" : ""}`}
                      onClick={() => setStatusFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="filter-pill-group" aria-label="상인 우호도 필터">
                  {(
                    [
                      ["all", "전체 우호도"],
                      ["1", "LL1"],
                      ["2", "LL2"],
                      ["3", "LL3"],
                      ["4", "LL4"],
                    ] as [LoyaltyFilter, string][]
                  ).map(([val, label]) => (
                    <button
                      key={val}
                      type="button"
                      className={`toggle-pill ${loyaltyFilter === val ? "active" : ""}`}
                      onClick={() => setLoyaltyFilter(val)}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="needed-toggles-row">
                  <label className={`inline-check-pill submit-toggle ${submissionOnly ? "active" : ""}`}>
                    <input
                      type="checkbox"
                      checked={submissionOnly}
                      onChange={(e) => setSubmissionOnly(e.target.checked)}
                    />
                    <Package size={13} />
                    <span>제출 퀘스트만</span>
                    <span className="pill-count">{submissionQuestCount}</span>
                  </label>

                  <label className="inline-check-pill">
                    <input
                      type="checkbox"
                      checked={kappaOnly}
                      onChange={(e) => setKappaOnly(e.target.checked)}
                    />
                    <span>카파 필수만</span>
                  </label>

                  {completedSet.size > 0 &&
                    (confirmResetQuests ? (
                      <div style={{ display: "inline-flex", gap: 5 }}>
                        <button
                          type="button"
                          className="text-btn danger"
                          onClick={() => {
                            onResetCompletedQuests();
                            setConfirmResetQuests(false);
                          }}
                        >
                          완료 {completedSet.size}건 초기화 확정
                        </button>
                        <button
                          type="button"
                          className="text-btn"
                          onClick={() => setConfirmResetQuests(false)}
                        >
                          취소
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="text-btn danger"
                        onClick={() => setConfirmResetQuests(true)}
                      >
                        <RotateCcw size={12} />
                        <span>완료 기록 초기화</span>
                      </button>
                    ))}
                </div>
              </div>
            </section>

            <div className="section-bar">
              <div className="section-bar-left">
                <span>
                  상인 <strong>{filteredData.sections.length}명</strong> ·{" "}
                  <strong>{filteredData.totalMatchingTasks}개</strong> 퀘스트
                </span>
              </div>

              {filteredData.sections.length > 0 && (
                <div style={{ display: "inline-flex", gap: 6 }}>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={expandAllTraders}
                  >
                    모두 펼치기
                  </button>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={collapseAllTraders}
                  >
                    모두 접기
                  </button>
                </div>
              )}
            </div>

            {filteredData.sections.length === 0 ? (
              <div className="empty-state">
                <Package size={30} color="var(--text-2)" style={{ margin: "0 auto 8px" }} />
                <h3>조건에 맞는 퀘스트가 없습니다</h3>
                <p>검색어 또는 우호도 · 제출 퀘스트 필터를 조정해 보세요.</p>
              </div>
            ) : (
              <div className="trader-accordion-list">
                {filteredData.sections.map((fSec) => {
                  const { section, tiers, visibleTaskCount, totalTaskCount, completedCount } = fSec;
                  const trader = section.trader;
                  const isOpen = isTraderExpanded(trader.id);
                  const pct =
                    totalTaskCount > 0 ? Math.round((completedCount / totalTaskCount) * 100) : 0;
                  const accentColor = getTraderColor(section.traderSlug);

                  return (
                    <section
                      key={trader.id}
                      className={`trader-accordion-card ${isOpen ? "open" : ""}`}
                    >
                      <button
                        type="button"
                        className="trader-accordion-head"
                        aria-expanded={isOpen}
                        onClick={() => toggleTrader(trader.id)}
                      >
                        <div className="trader-head-left">
                          <span className="trader-chevron">
                            {isOpen ? <ChevronDown size={17} /> : <ChevronRight size={17} />}
                          </span>
                          <div
                            className="trader-avatar"
                            style={{ borderColor: accentColor }}
                          >
                            <MiniIcon
                              remoteUrl={trader.imageLink}
                              alt={trader.nameKo}
                              size={32}
                            />
                          </div>
                          <div>
                            <div className="trader-name-line">
                              <span
                                className="trader-dot"
                                style={{ background: accentColor }}
                              />
                              <strong className="trader-ko">{trader.nameKo}</strong>
                              {trader.nameKo !== trader.nameEn && (
                                <span className="trader-en">{trader.nameEn}</span>
                              )}
                            </div>
                            <div className="trader-head-meta">
                              <span>
                                총 {totalTaskCount}개 퀘스트
                                {section.questlineCount > 0
                                  ? ` · 퀘스트라인 ${section.questlineCount}개`
                                  : ""}
                              </span>
                              {hasActiveFilters && (
                                <span className="trader-match-pill">
                                  표시 {visibleTaskCount}개
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="trader-head-right">
                          <span className="trader-pct-text">
                            완료 <strong>{completedCount}</strong> / {totalTaskCount} ({pct}%)
                          </span>
                          <div className="trader-mini-track">
                            <div
                              className="trader-mini-fill"
                              style={{
                                width: `${pct}%`,
                                background: accentColor,
                              }}
                            />
                          </div>
                        </div>
                      </button>

                      {isOpen && (
                        <div className="trader-accordion-body">
                          {tiers.map((tier) => {
                            const tierDone = tier.visibleTasks.filter((t) =>
                              completedSet.has(t.id),
                            ).length;

                            return (
                              <div key={tier.tierKey} className="ll-tier-section">
                                {section.isLoyaltyTrader && tier.loyaltyLevel !== null && (
                                  <div className="ll-tier-header">
                                    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                                      <span className={`ll-badge ll-${tier.loyaltyLevel}`}>
                                        LL{tier.loyaltyLevel}
                                      </span>
                                      <span className="ll-tier-label">{tier.labelKo}</span>
                                    </div>
                                    <span className="ll-tier-count">
                                      완료 {tierDone} / {tier.visibleTasks.length}
                                    </span>
                                  </div>
                                )}

                                <div className="ll-tier-entries">
                                  {tier.entries.map((entry) => {
                                    if (entry.kind === "solo") {
                                      return renderQuestRow(entry.task, {
                                        filteredFromLine: entry.filteredFromLine,
                                      });
                                    }

                                    const isLineCollapsed = collapsedLineIds.has(entry.id);
                                    const uncompletedVisibleIds = entry.visibleTasks
                                      .filter((t) => !completedSet.has(t.id))
                                      .map((t) => t.id);
                                    const completedVisibleCount =
                                      entry.visibleTasks.length - uncompletedVisibleIds.length;
                                    const isNarrowed =
                                      entry.visibleTasks.length < entry.allTasks.length;

                                    return (
                                      <div
                                        key={entry.id}
                                        className="questline-group-card"
                                        style={{ borderLeftColor: accentColor }}
                                      >
                                        <div className="questline-group-head">
                                          <button
                                            type="button"
                                            className="questline-collapse-btn"
                                            aria-expanded={!isLineCollapsed}
                                            onClick={() => toggleLineCollapse(entry.id)}
                                          >
                                            {isLineCollapsed ? (
                                              <ChevronRight size={14} />
                                            ) : (
                                              <ChevronDown size={14} />
                                            )}
                                            <GitBranch size={13} color={accentColor} />
                                            <strong className="questline-title">
                                              {entry.titleKo} 퀘스트라인
                                            </strong>
                                            {entry.anchorLoyaltyLevel !== null && (
                                              <span className="questline-ll-span">
                                                LL{entry.anchorLoyaltyLevel}
                                                {entry.maxLoyaltyLevel !== null &&
                                                entry.maxLoyaltyLevel !== entry.anchorLoyaltyLevel
                                                  ? ` → LL${entry.maxLoyaltyLevel}`
                                                  : ""}
                                              </span>
                                            )}
                                            <span className="questline-progress-badge">
                                              {completedVisibleCount}/{entry.visibleTasks.length} 완료
                                              {isNarrowed
                                                ? ` (표시 ${entry.visibleTasks.length}/전체 ${entry.allTasks.length})`
                                                : ""}
                                            </span>
                                          </button>

                                          {uncompletedVisibleIds.length > 0 && (
                                            <button
                                              type="button"
                                              className="text-btn"
                                              onClick={() => onCompleteQuestIds(uncompletedVisibleIds)}
                                              title="이 퀘스트라인의 미완료 단계를 한 번에 완료 처리"
                                            >
                                              <Check size={12} />
                                              <span>
                                                {isNarrowed ? "표시 항목 완료" : "라인 전체 완료"} (
                                                {uncompletedVisibleIds.length})
                                              </span>
                                            </button>
                                          )}
                                        </div>

                                        {!isLineCollapsed && (
                                          <div className="questline-group-body">
                                            {entry.visibleTasks.map((qt) => {
                                              const qMeta = organization.metaByTaskId[qt.id];
                                              return renderQuestRow(qt, {
                                                stepNumber: qMeta?.questlineStepIndex ?? 1,
                                              });
                                            })}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="progress-panel-stack">
            <section className="progress-header-card">
              <div className="progress-header-top">
                <div>
                  <strong style={{ fontSize: 15 }}>하이드아웃 건설 진행률</strong>
                  <div style={{ fontSize: 12, color: "var(--text-1)", marginTop: 2 }}>
                    각 시설의 현재 건설 완료 레벨을 선택하면, 남은 업그레이드 재료만{" "}
                    <strong>필요 아이템</strong>에 합산됩니다.
                  </div>
                </div>
                <div className="progress-nums">
                  <span>
                    총 <strong>{hideoutProgress.built}</strong> / {hideoutProgress.total} 레벨 ({hideoutPct}%)
                  </span>
                </div>
              </div>
              <div className="progress-track">
                <div
                  className="progress-fill hideout"
                  style={{ width: `${Math.min(100, hideoutPct)}%` }}
                />
              </div>
            </section>

            <section className="needed-toolbar">
              <div className="needed-toolbar-top">
                <div className="search-input-wrap" style={{ flex: 1, minWidth: 230 }}>
                  <Search size={16} color="var(--text-2)" />
                  <input
                    type="text"
                    className="search-input"
                    aria-label="하이드아웃 시설 검색"
                    placeholder="시설명 또는 필요 재료 검색 (예: 발전기, 창고, GPU, ㅂㅈ)..."
                    value={hideoutQuery}
                    onChange={(e) => setHideoutQuery(e.target.value)}
                  />
                  {hideoutQuery && (
                    <button
                      type="button"
                      className="icon-btn-sm"
                      onClick={() => setHideoutQuery("")}
                      aria-label="검색어 지우기"
                    >
                      <X size={13} />
                    </button>
                  )}
                </div>

                <div className="sample-test-row">
                  {stashStation && (
                    <>
                      <button
                        type="button"
                        className="sample-pill-btn"
                        onClick={() => onSetHideoutLevel(stashStation.id, 1)}
                        title="Standard Edition 시작 상태 (창고 Lv 1)"
                      >
                        스탠다드 (창고 Lv 1)
                      </button>
                      <button
                        type="button"
                        className="sample-pill-btn"
                        onClick={() => onSetHideoutLevel(stashStation.id, 4)}
                        title="Edge of Darkness / Unheard Edition (창고 Lv 4)"
                      >
                        EoD · 언허드 (창고 Lv 4)
                      </button>
                    </>
                  )}

                  {confirmResetHideout ? (
                    <div style={{ display: "inline-flex", gap: 5 }}>
                      <button
                        type="button"
                        className="text-btn danger"
                        onClick={() => {
                          onResetHideoutLevels();
                          setConfirmResetHideout(false);
                        }}
                      >
                        전체 Lv 0 초기화 확정
                      </button>
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => setConfirmResetHideout(false)}
                      >
                        취소
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="text-btn danger"
                      onClick={() => setConfirmResetHideout(true)}
                    >
                      <RotateCcw size={12} />
                      <span>전체 초기화 (Lv 0)</span>
                    </button>
                  )}
                </div>
              </div>
            </section>

            <section className="hideout-grid" aria-label="하이드아웃 시설 목록">
              {filteredStations.map((st) => {
                const built = Math.min(st.maxLevel, hideoutLevels[st.id] ?? 0);
                const isMaxed = built >= st.maxLevel;
                const nextLevelSpec = st.levels.find((l) => l.level === built + 1);

                return (
                  <div
                    key={st.id}
                    className={`hideout-card ${isMaxed ? "maxed" : built > 0 ? "started" : ""}`}
                  >
                    <div className="hideout-card-head">
                      <div className="hideout-title-wrap">
                        <MiniIcon
                          localPath={st.localIconPath}
                          remoteUrl={st.imageLink}
                          alt={st.nameKo}
                          size={38}
                        />
                        <div>
                          <div className="hideout-name-ko">{st.nameKo}</div>
                          {st.nameKo !== st.nameEn && (
                            <div className="hideout-name-en">{st.nameEn}</div>
                          )}
                        </div>
                      </div>
                      <span className={`hideout-lvl-badge ${isMaxed ? "maxed" : ""}`}>
                        Lv.{built} / {st.maxLevel}
                      </span>
                    </div>

                    <div className="hideout-level-pills" role="group" aria-label={`${st.nameKo} 레벨 설정`}>
                      {Array.from({ length: st.maxLevel + 1 }, (_, lvl) => (
                        <button
                          key={lvl}
                          type="button"
                          className={`lvl-pill ${built === lvl ? "current" : built > lvl ? "passed" : ""}`}
                          onClick={() => onSetHideoutLevel(st.id, lvl)}
                          title={`${st.nameKo} Lv.${lvl}로 설정`}
                        >
                          {lvl === 0 ? "0" : `Lv.${lvl}`}
                        </button>
                      ))}
                    </div>

                    <div className="hideout-next-box">
                      {isMaxed ? (
                        <div className="hideout-maxed-banner">
                          <CheckCircle2 size={13} />
                          <span>최대 레벨 건설 완료</span>
                        </div>
                      ) : nextLevelSpec ? (
                        <>
                          <div className="hideout-next-head">
                            <span>다음 업그레이드 (Lv.{nextLevelSpec.level})</span>
                            {nextLevelSpec.itemRequirements.length === 0 && (
                              <span style={{ color: "var(--text-2)" }}>재료 없음</span>
                            )}
                          </div>
                          {nextLevelSpec.itemRequirements.length > 0 && (
                            <div className="hideout-req-chips">
                              {nextLevelSpec.itemRequirements.map((req) => {
                                const meta = neededItemsById[req.itemId];
                                return (
                                  <span
                                    key={req.itemId}
                                    className="mini-req-chip"
                                    title={meta?.nameKo ?? req.itemId}
                                  >
                                    <MiniIcon
                                      localPath={meta?.localIconPath}
                                      remoteUrl={meta?.iconLink}
                                      alt={meta?.nameKo ?? req.itemId}
                                      size={20}
                                    />
                                    <span>
                                      {meta?.shortNameKo ?? req.itemId}{" "}
                                      {meta?.isCurrency
                                        ? formatCurrencyCount(req.count, req.itemId)
                                        : `×${req.count}`}
                                    </span>
                                    {req.foundInRaid && (
                                      <span className="fir-tag-xs">FIR</span>
                                    )}
                                  </span>
                                );
                              })}
                            </div>
                          )}
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </section>
          </div>
        )}
      </div>
    </main>
  );
}
