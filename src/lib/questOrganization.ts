import type { TarkovTask, TraderInfo } from "../types/tarkov";

export const TRADER_DISPLAY_ORDER = [
  "prapor",
  "therapist",
  "skier",
  "peacekeeper",
  "mechanic",
  "ragman",
  "jaeger",
  "fence",
  "ref",
  "btr-driver",
  "lightkeeper",
] as const;

export const LOYALTY_TRADER_SLUGS = new Set([
  "prapor",
  "therapist",
  "skier",
  "peacekeeper",
  "mechanic",
  "ragman",
  "jaeger",
]);

export type LoyaltyLevel = 1 | 2 | 3 | 4;

const STANDING_TO_LL: [number, LoyaltyLevel][] = [
  [0.1, 1],
  [0.25, 2],
  [0.75, 3],
  [1.5, 4],
];

export interface CrossTraderPrereqRef {
  taskId: string;
  nameKo: string;
  traderNameKo: string;
}

export interface TaskProgressionMeta {
  taskId: string;
  traderSlug: string;
  loyaltyLevel: LoyaltyLevel | null;
  unlockStep: number;
  isGroundZeroStarter: boolean;
  isSubmission: boolean;
  reputationLabel: string | null;
  crossTraderPrereqs: CrossTraderPrereqRef[];
  questlineId: string | null;
  questlineTitleKo: string | null;
  questlineStepIndex: number | null;
  questlineTotalCount: number | null;
}

export interface QuestlineEntry {
  kind: "questline" | "solo";
  id: string;
  titleKo: string;
  tasks: TarkovTask[];
  anchorLoyaltyLevel: LoyaltyLevel | null;
  maxLoyaltyLevel: LoyaltyLevel | null;
  anchorStep: number;
  anchorEffectiveLevel: number;
  isStarter: boolean;
  hasCrossTraderPrereq: boolean;
  fenceRank: number;
}

export interface LoyaltyTierBucket {
  tierKey: string;
  loyaltyLevel: LoyaltyLevel | null;
  labelKo: string;
  entries: QuestlineEntry[];
  taskCount: number;
}

export interface TraderQuestSection {
  trader: TraderInfo;
  traderSlug: string;
  isLoyaltyTrader: boolean;
  tiers: LoyaltyTierBucket[];
  tasks: TarkovTask[];
  questlineCount: number;
  submissionCount: number;
}

export interface OrganizedQuestsResult {
  traderSections: TraderQuestSection[];
  metaByTaskId: Record<string, TaskProgressionMeta>;
}

export function getTraderDisplayIndex(normalizedName: string): number {
  const idx = TRADER_DISPLAY_ORDER.indexOf(
    normalizedName as (typeof TRADER_DISPLAY_ORDER)[number],
  );
  return idx === -1 ? TRADER_DISPLAY_ORDER.length + 1 : idx;
}

export function isSubmissionQuest(task: TarkovTask): boolean {
  return task.objectives.some((o) => o.type === "giveItem");
}

function clampLl(val: number): LoyaltyLevel {
  if (val <= 1) return 1;
  if (val >= 4) return 4;
  return Math.round(val) as LoyaltyLevel;
}

function resolveStandingLl(standing: number): LoyaltyLevel | null {
  const rounded = Math.round(standing * 1000) / 1000;
  for (const [target, ll] of STANDING_TO_LL) {
    if (Math.abs(rounded - target) < 0.002) {
      return ll;
    }
  }
  return null;
}

function parsePartNumber(name: string): number {
  const m = /(?:Part|파트)\s*(\d+)/i.exec(name);
  return m ? Number.parseInt(m[1], 10) : 999;
}

function deriveQuestlineTitleKo(orderedTasks: TarkovTask[]): string {
  const prefixCounts = new Map<string, { count: number; firstIdx: number }>();
  orderedTasks.forEach((task, idx) => {
    const sepIdx = task.nameKo.indexOf(" - ");
    if (sepIdx <= 0) return;
    const prefix = task.nameKo.slice(0, sepIdx).trim();
    if (!prefix) return;
    const prev = prefixCounts.get(prefix);
    if (prev) {
      prev.count += 1;
    } else {
      prefixCounts.set(prefix, { count: 1, firstIdx: idx });
    }
  });

  let bestPrefix: string | null = null;
  let bestCount = 1;
  let bestFirstIdx = Number.MAX_SAFE_INTEGER;
  for (const [prefix, info] of prefixCounts.entries()) {
    if (
      info.count >= 2 &&
      (info.count > bestCount ||
        (info.count === bestCount && info.firstIdx < bestFirstIdx))
    ) {
      bestPrefix = prefix;
      bestCount = info.count;
      bestFirstIdx = info.firstIdx;
    }
  }

  return bestPrefix ?? orderedTasks[0].nameKo;
}

function buildReputationLabel(task: TarkovTask): string | null {
  const levelReqs = task.traderRequirements.filter(
    (r) => r.requirementType === "level" && r.value >= 4,
  );
  const distinctLl4Traders = new Set(levelReqs.map((r) => r.traderId));
  const repReqs = task.traderRequirements.filter(
    (r) => r.requirementType === "reputation",
  );

  const parts: string[] = [];
  if (distinctLl4Traders.size >= 4) {
    parts.push("전 상인 LL4");
  }
  if (repReqs.length > 0) {
    const first = repReqs[0];
    const cmp =
      first.compareMethod === "<="
        ? "≤"
        : first.compareMethod === ">="
          ? "≥"
          : first.compareMethod;
    parts.push(`평판 ${cmp} ${first.value}`);
  }

  return parts.length > 0 ? parts.join(" · ") : null;
}

function getFenceSortRank(task: TarkovTask): number {
  const ll4Count = new Set(
    task.traderRequirements
      .filter((r) => r.requirementType === "level" && r.value >= 4)
      .map((r) => r.traderId),
  ).size;
  if (ll4Count >= 4 || task.minPlayerLevel >= 40) return 4;

  const repReqs = task.traderRequirements.filter(
    (r) => r.requirementType === "reputation",
  );
  if (repReqs.length === 0) return 0;

  const first = repReqs[0];
  if (first.compareMethod.includes("<") || first.value < 0) return 3;
  if (first.value >= 4) return 2;
  if (first.value >= 1) return 1;
  return 0;
}

function getTraderSlug(
  traderId: string,
  tradersById: Record<string, TraderInfo>,
  fallbackNameEn?: string,
): string {
  const info = tradersById[traderId];
  if (info?.normalizedName) return info.normalizedName;
  return (fallbackNameEn || traderId).toLowerCase().replace(/\s+/g, "-");
}

function compareEntries(
  a: QuestlineEntry,
  b: QuestlineEntry,
  isFence: boolean,
): number {
  if (isFence && a.fenceRank !== b.fenceRank) {
    return a.fenceRank - b.fenceRank;
  }
  if (a.anchorStep !== b.anchorStep) {
    return a.anchorStep - b.anchorStep;
  }
  if (a.isStarter !== b.isStarter) {
    return a.isStarter ? -1 : 1;
  }
  if (a.hasCrossTraderPrereq !== b.hasCrossTraderPrereq) {
    return a.hasCrossTraderPrereq ? 1 : -1;
  }
  if (a.anchorEffectiveLevel !== b.anchorEffectiveLevel) {
    return a.anchorEffectiveLevel - b.anchorEffectiveLevel;
  }
  return a.titleKo.localeCompare(b.titleKo, "ko");
}

export function organizeQuests(
  tasks: TarkovTask[],
  tasksById: Record<string, TarkovTask>,
  traders: TraderInfo[],
  tradersById: Record<string, TraderInfo>,
): OrganizedQuestsResult {
  const taskByIdMap: Record<string, TarkovTask> = { ...tasksById };
  for (const t of tasks) {
    if (!taskByIdMap[t.id]) taskByIdMap[t.id] = t;
  }

  // Pass 1: Map globalVariable ID -> Loyalty Level from standing rewards
  const gvToLl: Record<string, LoyaltyLevel> = {};
  for (const t of tasks) {
    const slug = getTraderSlug(t.traderId, tradersById, t.traderNameEn);
    if (!LOYALTY_TRADER_SLUGS.has(slug)) continue;

    const ownStanding = (t.rewards?.traderStanding ?? []).find(
      (s) => s.traderId === t.traderId,
    );
    const standingLl =
      ownStanding !== undefined ? resolveStandingLl(ownStanding.standing) : null;
    if (!standingLl) continue;

    for (const oreq of t.otherRequirements ?? []) {
      if (oreq.type === "globalVariable" && oreq.variableId) {
        gvToLl[oreq.variableId] = standingLl;
      }
    }
  }

  // Pass 2: Direct Loyalty Level, unlockStep, starter marker, reputation label
  const directLl: Record<string, LoyaltyLevel | null> = {};
  const unlockStepById: Record<string, number> = {};
  const starterById: Record<string, boolean> = {};
  const submissionById: Record<string, boolean> = {};
  const repLabelById: Record<string, string | null> = {};

  for (const t of tasks) {
    const slug = getTraderSlug(t.traderId, tradersById, t.traderNameEn);
    let step = 0;
    let gvLl: LoyaltyLevel | null = null;
    for (const oreq of t.otherRequirements ?? []) {
      if (oreq.type === "globalVariable") {
        if (oreq.variableId && gvToLl[oreq.variableId]) {
          gvLl = gvToLl[oreq.variableId];
        }
        if (typeof oreq.value === "number" && Number.isFinite(oreq.value)) {
          step = Math.max(step, Math.floor(oreq.value));
        }
      }
    }

    unlockStepById[t.id] = step;
    starterById[t.id] = t.minPlayerLevel === 1 && t.maps.includes("ground-zero");
    submissionById[t.id] = isSubmissionQuest(t);
    repLabelById[t.id] = buildReputationLabel(t);

    if (!LOYALTY_TRADER_SLUGS.has(slug)) {
      directLl[t.id] = null;
      continue;
    }

    const ownLlReq = t.traderRequirements.find(
      (r) => r.requirementType === "level" && r.traderId === t.traderId,
    );
    const ownStanding = (t.rewards?.traderStanding ?? []).find(
      (s) => s.traderId === t.traderId,
    );
    const standingLl =
      ownStanding !== undefined ? resolveStandingLl(ownStanding.standing) : null;
    const anyLlValues = t.traderRequirements
      .filter((r) => r.requirementType === "level")
      .map((r) => r.value);
    const maxAnyLl =
      anyLlValues.length > 0 ? clampLl(Math.max(...anyLlValues)) : null;

    if (ownLlReq) {
      directLl[t.id] = clampLl(ownLlReq.value);
    } else if (standingLl) {
      directLl[t.id] = standingLl;
    } else if (gvLl) {
      directLl[t.id] = gvLl;
    } else {
      directLl[t.id] = maxAnyLl;
    }
  }

  // Pass 3: Prerequisite propagation
  const resolvedLl: Record<string, LoyaltyLevel | null> = { ...directLl };
  for (let iter = 0; iter < 15; iter++) {
    let changed = false;
    for (const t of tasks) {
      const slug = getTraderSlug(t.traderId, tradersById, t.traderNameEn);
      if (!LOYALTY_TRADER_SLUGS.has(slug) || resolvedLl[t.id] !== null) {
        continue;
      }
      const preLls = t.prerequisites
        .map((p) => resolvedLl[p.taskId])
        .filter((lv): lv is LoyaltyLevel => lv !== null && lv !== undefined);
      if (preLls.length > 0) {
        resolvedLl[t.id] = clampLl(Math.max(...preLls));
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Pass 4: Fallback by minPlayerLevel for remaining loyalty-trader tasks
  for (const t of tasks) {
    const slug = getTraderSlug(t.traderId, tradersById, t.traderNameEn);
    if (!LOYALTY_TRADER_SLUGS.has(slug) || resolvedLl[t.id] !== null) {
      continue;
    }
    const lv = t.minPlayerLevel;
    resolvedLl[t.id] = lv >= 35 ? 4 : lv >= 22 ? 3 : lv >= 12 ? 2 : 1;
  }

  // Cross-trader prerequisite tracking + same-trader undirected adjacency
  const crossPrereqsById: Record<string, CrossTraderPrereqRef[]> = {};
  const sameTraderAdj = new Map<string, Set<string>>();
  for (const t of tasks) {
    sameTraderAdj.set(t.id, new Set());
    crossPrereqsById[t.id] = [];
  }

  for (const t of tasks) {
    for (const p of t.prerequisites) {
      const preTask = taskByIdMap[p.taskId];
      if (!preTask) continue;
      if (preTask.traderId === t.traderId) {
        sameTraderAdj.get(t.id)?.add(preTask.id);
        sameTraderAdj.get(preTask.id)?.add(t.id);
      } else {
        crossPrereqsById[t.id].push({
          taskId: preTask.id,
          nameKo: preTask.nameKo,
          traderNameKo: preTask.traderNameKo,
        });
      }
    }
    for (const u of t.unlocks) {
      const nextTask = taskByIdMap[u.taskId];
      if (!nextTask || nextTask.traderId !== t.traderId) continue;
      sameTraderAdj.get(t.id)?.add(nextTask.id);
      sameTraderAdj.get(nextTask.id)?.add(t.id);
    }
  }

  // Same-trader connected components -> Questlines / Solo entries
  const visited = new Set<string>();
  const entriesByTraderId = new Map<string, QuestlineEntry[]>();
  const metaByTaskId: Record<string, TaskProgressionMeta> = {};

  const effectivePlayerLevel = (t: TarkovTask) =>
    t.minPlayerLevel <= 1 ? 1 : t.minPlayerLevel;

  const compareInternalTask = (a: TarkovTask, b: TarkovTask): number => {
    const llA = resolvedLl[a.id] ?? 99;
    const llB = resolvedLl[b.id] ?? 99;
    if (llA !== llB) return llA - llB;
    const stepA = unlockStepById[a.id] ?? 0;
    const stepB = unlockStepById[b.id] ?? 0;
    if (stepA !== stepB) return stepA - stepB;
    const lvA = effectivePlayerLevel(a);
    const lvB = effectivePlayerLevel(b);
    if (lvA !== lvB) return lvA - lvB;
    const partA = parsePartNumber(a.nameEn);
    const partB = parsePartNumber(b.nameEn);
    if (partA !== partB) return partA - partB;
    return a.nameEn.localeCompare(b.nameEn);
  };

  for (const t of tasks) {
    if (visited.has(t.id)) continue;

    const compIds: string[] = [];
    const stack = [t.id];
    visited.add(t.id);
    while (stack.length > 0) {
      const cur = stack.pop()!;
      compIds.push(cur);
      for (const nb of sameTraderAdj.get(cur) ?? []) {
        if (!visited.has(nb)) {
          visited.add(nb);
          stack.push(nb);
        }
      }
    }

    const compSet = new Set(compIds);
    const indeg = new Map<string, number>();
    const outEdges = new Map<string, Set<string>>();
    for (const id of compIds) {
      indeg.set(id, 0);
      outEdges.set(id, new Set());
    }
    for (const id of compIds) {
      const task = taskByIdMap[id];
      for (const p of task.prerequisites) {
        if (compSet.has(p.taskId) && !outEdges.get(p.taskId)!.has(id)) {
          outEdges.get(p.taskId)!.add(id);
          indeg.set(id, (indeg.get(id) ?? 0) + 1);
        }
      }
      for (const u of task.unlocks) {
        if (compSet.has(u.taskId) && !outEdges.get(id)!.has(u.taskId)) {
          outEdges.get(id)!.add(u.taskId);
          indeg.set(u.taskId, (indeg.get(u.taskId) ?? 0) + 1);
        }
      }
    }

    let orderedTasks: TarkovTask[];
    const rootTasks: TarkovTask[] = [];

    if (compIds.length >= 2) {
      const remIndeg = new Map(indeg);
      const ready: TarkovTask[] = [];
      for (const id of compIds) {
        if ((remIndeg.get(id) ?? 0) === 0) {
          const rt = taskByIdMap[id];
          ready.push(rt);
          rootTasks.push(rt);
        }
      }
      ready.sort(compareInternalTask);

      orderedTasks = [];
      const seenOrdered = new Set<string>();
      while (ready.length > 0) {
        const cur = ready.shift()!;
        if (seenOrdered.has(cur.id)) continue;
        orderedTasks.push(cur);
        seenOrdered.add(cur.id);
        for (const nextId of outEdges.get(cur.id) ?? []) {
          const nextDeg = (remIndeg.get(nextId) ?? 0) - 1;
          remIndeg.set(nextId, nextDeg);
          if (nextDeg <= 0 && !seenOrdered.has(nextId)) {
            ready.push(taskByIdMap[nextId]);
            ready.sort(compareInternalTask);
          }
        }
      }

      if (orderedTasks.length < compIds.length) {
        const rest = compIds
          .filter((id) => !seenOrdered.has(id))
          .map((id) => taskByIdMap[id])
          .sort(compareInternalTask);
        orderedTasks.push(...rest);
      }
    } else {
      orderedTasks = [t];
      rootTasks.push(t);
    }

    const effectiveRoots = rootTasks.length > 0 ? rootTasks : [orderedTasks[0]];
    const isLine = orderedTasks.length >= 2;
    const lineId = `line:${orderedTasks[0].id}`;
    const lineTitleKo = isLine
      ? deriveQuestlineTitleKo(orderedTasks)
      : orderedTasks[0].nameKo;

    const rootLls = effectiveRoots
      .map((rt) => resolvedLl[rt.id])
      .filter((lv): lv is LoyaltyLevel => lv !== null);
    const allLls = orderedTasks
      .map((ot) => resolvedLl[ot.id])
      .filter((lv): lv is LoyaltyLevel => lv !== null);

    const anchorLoyaltyLevel =
      rootLls.length > 0
        ? clampLl(Math.min(...rootLls))
        : allLls.length > 0
          ? clampLl(Math.min(...allLls))
          : null;
    const maxLoyaltyLevel =
      allLls.length > 0 ? clampLl(Math.max(...allLls)) : null;

    const anchorStep = Math.min(
      ...effectiveRoots.map((rt) => unlockStepById[rt.id] ?? 0),
    );
    const anchorEffectiveLevel = Math.min(
      ...effectiveRoots.map(effectivePlayerLevel),
    );
    const isStarter = effectiveRoots.some((rt) => starterById[rt.id]);
    const hasCrossTraderPrereq = effectiveRoots.some(
      (rt) => (crossPrereqsById[rt.id]?.length ?? 0) > 0,
    );
    const fenceRank = Math.min(...effectiveRoots.map(getFenceSortRank));

    orderedTasks.forEach((ot, idx) => {
      const slug = getTraderSlug(ot.traderId, tradersById, ot.traderNameEn);
      metaByTaskId[ot.id] = {
        taskId: ot.id,
        traderSlug: slug,
        loyaltyLevel: resolvedLl[ot.id] ?? null,
        unlockStep: unlockStepById[ot.id] ?? 0,
        isGroundZeroStarter: starterById[ot.id] ?? false,
        isSubmission: submissionById[ot.id] ?? false,
        reputationLabel: repLabelById[ot.id] ?? null,
        crossTraderPrereqs: crossPrereqsById[ot.id] ?? [],
        questlineId: isLine ? lineId : null,
        questlineTitleKo: isLine ? lineTitleKo : null,
        questlineStepIndex: isLine ? idx + 1 : null,
        questlineTotalCount: isLine ? orderedTasks.length : null,
      };
    });

    const traderId = orderedTasks[0].traderId;
    const list = entriesByTraderId.get(traderId) ?? [];
    list.push({
      kind: isLine ? "questline" : "solo",
      id: isLine ? lineId : orderedTasks[0].id,
      titleKo: lineTitleKo,
      tasks: orderedTasks,
      anchorLoyaltyLevel,
      maxLoyaltyLevel,
      anchorStep,
      anchorEffectiveLevel,
      isStarter,
      hasCrossTraderPrereq,
      fenceRank,
    });
    entriesByTraderId.set(traderId, list);
  }

  // Group entries per trader into Loyalty Tiers and canonical trader order
  const sortedTraders = [...traders].sort((a, b) => {
    const idxA = getTraderDisplayIndex(a.normalizedName);
    const idxB = getTraderDisplayIndex(b.normalizedName);
    if (idxA !== idxB) return idxA - idxB;
    return a.nameEn.localeCompare(b.nameEn);
  });

  const traderSections: TraderQuestSection[] = [];
  for (const trader of sortedTraders) {
    const entries = entriesByTraderId.get(trader.id);
    if (!entries || entries.length === 0) continue;

    const traderSlug = trader.normalizedName;
    const isLoyaltyTrader = LOYALTY_TRADER_SLUGS.has(traderSlug);
    const isFence = traderSlug === "fence";

    const tiers: LoyaltyTierBucket[] = [];
    if (isLoyaltyTrader) {
      const levels: LoyaltyLevel[] = [1, 2, 3, 4];
      for (const ll of levels) {
        const bucketEntries = entries
          .filter((e) => e.anchorLoyaltyLevel === ll)
          .sort((a, b) => compareEntries(a, b, false));
        if (bucketEntries.length === 0) continue;
        tiers.push({
          tierKey: `ll-${ll}`,
          loyaltyLevel: ll,
          labelKo: `우호도 ${ll}레벨`,
          entries: bucketEntries,
          taskCount: bucketEntries.reduce((sum, e) => sum + e.tasks.length, 0),
        });
      }
      // Safety catch-all if any task ever ended up with null LL
      const nullEntries = entries
        .filter((e) => e.anchorLoyaltyLevel === null)
        .sort((a, b) => compareEntries(a, b, false));
      if (nullEntries.length > 0) {
        tiers.push({
          tierKey: "special",
          loyaltyLevel: null,
          labelKo: "기타",
          entries: nullEntries,
          taskCount: nullEntries.reduce((sum, e) => sum + e.tasks.length, 0),
        });
      }
    } else {
      const sortedEntries = [...entries].sort((a, b) =>
        compareEntries(a, b, isFence),
      );
      tiers.push({
        tierKey: "special",
        loyaltyLevel: null,
        labelKo: trader.nameKo,
        entries: sortedEntries,
        taskCount: sortedEntries.reduce((sum, e) => sum + e.tasks.length, 0),
      });
    }

    const sectionTasks = tiers.flatMap((tier) =>
      tier.entries.flatMap((entry) => entry.tasks),
    );
    const questlineCount = entries.filter((e) => e.kind === "questline").length;
    const submissionCount = sectionTasks.filter((t) => submissionById[t.id]).length;

    traderSections.push({
      trader,
      traderSlug,
      isLoyaltyTrader,
      tiers,
      tasks: sectionTasks,
      questlineCount,
      submissionCount,
    });
  }

  return { traderSections, metaByTaskId };
}

export function sortTasksByProgression(
  tasks: TarkovTask[],
  tasksById: Record<string, TarkovTask>,
  tradersById: Record<string, TraderInfo>,
): TarkovTask[] {
  const uniqueTraders = new Map<string, TraderInfo>();
  for (const t of tasks) {
    if (tradersById[t.traderId]) {
      uniqueTraders.set(t.traderId, tradersById[t.traderId]);
    } else if (!uniqueTraders.has(t.traderId)) {
      uniqueTraders.set(t.traderId, {
        id: t.traderId,
        normalizedName: t.traderNameEn.toLowerCase().replace(/\s+/g, "-"),
        nameEn: t.traderNameEn,
        nameKo: t.traderNameKo,
      });
    }
  }

  const { traderSections } = organizeQuests(
    tasks,
    tasksById,
    Array.from(uniqueTraders.values()),
    tradersById,
  );
  const ordered = traderSections.flatMap((sec) => sec.tasks);
  if (ordered.length === tasks.length) return ordered;

  const included = new Set(ordered.map((t) => t.id));
  const rest = tasks.filter((t) => !included.has(t.id));
  return [...ordered, ...rest];
}
