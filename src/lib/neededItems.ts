import type {
  HideoutStationSpec,
  NeededItemMeta,
  TarkovTask,
} from "../types/tarkov";

export const COLLECTOR_TASK_ID = "5c51aac186f77432ea65c552";

export function isCollectorTask(task: Pick<TarkovTask, "id" | "nameEn">): boolean {
  return (
    task.id === COLLECTOR_TASK_ID ||
    task.nameEn.trim().toLowerCase() === "collector"
  );
}

export interface QuestItemBreakdownEntry {
  taskId: string;
  taskNameKo: string;
  taskNameEn: string;
  traderId: string;
  traderNameKo: string;
  objectiveId: string;
  descriptionKo: string;
  kind: "give" | "plant" | "mark";
  count: number;
  foundInRaid: boolean;
  optional: boolean;
  kappaRequired: boolean;
  isCollector: boolean;
}

export interface HideoutItemBreakdownEntry {
  stationId: string;
  stationNameKo: string;
  stationNameEn: string;
  stationLocalIconPath?: string;
  stationImageLink?: string;
  level: number;
  count: number;
  foundInRaid: boolean;
}

export interface AggregatedNeededItem {
  item: NeededItemMeta;
  totalCount: number;
  totalFirCount: number;
  questGiveCount: number;
  questGiveFirCount: number;
  questPlantCount: number;
  questPlantFirCount: number;
  hideoutCount: number;
  hideoutFirCount: number;
  collectorFirCount: number;
  collectorObjectiveIds: string[];
  questBreakdown: QuestItemBreakdownEntry[];
  hideoutBreakdown: HideoutItemBreakdownEntry[];
}

export interface ChoiceItemObjective {
  id: string;
  taskId: string;
  taskNameKo: string;
  taskNameEn: string;
  traderId: string;
  traderNameKo: string;
  kind: "give" | "plant";
  descriptionKo: string;
  count: number;
  foundInRaid: boolean;
  optional: boolean;
  kappaRequired: boolean;
  optionCount: number;
  sampleItems: NeededItemMeta[];
}

export interface NeededItemsSummaryStats {
  remainingQuests: number;
  totalQuests: number;
  remainingHideoutLevels: number;
  totalHideoutLevels: number;
  uniqueItemCount: number;
  totalItemUnits: number;
  totalFirUnits: number;
  collectorTotalItems: number;
  collectorRemainingItems: number;
  collectorTaskCompleted: boolean;
}

export interface NeededItemsAggregationResult {
  items: AggregatedNeededItem[];
  currencies: AggregatedNeededItem[];
  choiceObjectives: ChoiceItemObjective[];
  stats: NeededItemsSummaryStats;
}

export interface AggregateNeededItemsOptions {
  kappaOnly: boolean;
  includePlantAndMark: boolean;
  includeOptional: boolean;
}

function getFallbackItemMeta(id: string): NeededItemMeta {
  return {
    id,
    normalizedName: id,
    nameEn: id,
    nameKo: id,
    shortNameEn: id,
    shortNameKo: id,
    iconLink: `https://assets.tarkov.dev/${id}-icon.webp`,
    localIconPath: `data/items/icons/${id}.webp`,
    wikiLink: null,
    isCurrency:
      id === "5449016a4bdc2d6f028b456f" ||
      id === "5696686a4bdc2da3298b456a" ||
      id === "569668774bdc2da2298b4568",
  };
}

export function aggregateNeededItems(params: {
  tasks: TarkovTask[];
  hideoutStations: HideoutStationSpec[];
  neededItemsById: Record<string, NeededItemMeta>;
  completedQuestIds: Set<string>;
  completedObjectiveIds?: Set<string>;
  hideoutLevels: Record<string, number>;
  options: AggregateNeededItemsOptions;
}): NeededItemsAggregationResult {
  const {
    tasks,
    hideoutStations,
    neededItemsById,
    completedQuestIds,
    completedObjectiveIds,
    hideoutLevels,
    options,
  } = params;

  const map = new Map<string, AggregatedNeededItem>();
  const choiceObjectives: ChoiceItemObjective[] = [];

  const getOrCreate = (itemId: string): AggregatedNeededItem => {
    let entry = map.get(itemId);
    if (!entry) {
      entry = {
        item: neededItemsById[itemId] ?? getFallbackItemMeta(itemId),
        totalCount: 0,
        totalFirCount: 0,
        questGiveCount: 0,
        questGiveFirCount: 0,
        questPlantCount: 0,
        questPlantFirCount: 0,
        hideoutCount: 0,
        hideoutFirCount: 0,
        collectorFirCount: 0,
        collectorObjectiveIds: [],
        questBreakdown: [],
        hideoutBreakdown: [],
      };
      map.set(itemId, entry);
    }
    return entry;
  };

  let remainingQuests = 0;
  let collectorTotalItems = 0;
  let collectorRemainingItems = 0;
  let collectorTaskCompleted = false;

  for (const task of tasks) {
    if (options.kappaOnly && !task.kappaRequired) continue;
    const collectorTask = isCollectorTask(task);
    const isTaskCompleted = completedQuestIds.has(task.id);

    if (collectorTask) {
      for (const obj of task.objectives) {
        if (obj.optional && !options.includeOptional) continue;
        if (
          obj.type === "giveItem" &&
          Boolean(obj.conditions?.foundInRaid) &&
          (obj.itemIds || []).length === 1
        ) {
          collectorTotalItems += 1;
        }
      }
      if (isTaskCompleted) {
        collectorTaskCompleted = true;
      }
    }

    if (isTaskCompleted) continue;
    remainingQuests += 1;

    for (const obj of task.objectives) {
      if (obj.optional && !options.includeOptional) continue;
      if (completedObjectiveIds?.has(obj.id)) continue;

      const cond = obj.conditions || {};
      const count = typeof cond.count === "number" && cond.count > 0 ? cond.count : 1;
      const fir = Boolean(cond.foundInRaid);
      const ids = obj.itemIds || [];

      if (obj.type === "giveItem") {
        if (ids.length === 1) {
          const itemId = ids[0];
          const agg = getOrCreate(itemId);
          agg.totalCount += count;
          agg.questGiveCount += count;
          if (fir) {
            agg.totalFirCount += count;
            agg.questGiveFirCount += count;
          }
          if (collectorTask && fir) {
            collectorRemainingItems += 1;
            agg.collectorFirCount += count;
            agg.collectorObjectiveIds.push(obj.id);
          }
          agg.questBreakdown.push({
            taskId: task.id,
            taskNameKo: task.nameKo,
            taskNameEn: task.nameEn,
            traderId: task.traderId,
            traderNameKo: task.traderNameKo,
            objectiveId: obj.id,
            descriptionKo: obj.descriptionKo,
            kind: "give",
            count,
            foundInRaid: fir,
            optional: obj.optional,
            kappaRequired: task.kappaRequired,
            isCollector: collectorTask,
          });
        } else if (ids.length > 1) {
          choiceObjectives.push({
            id: `${task.id}:${obj.id}`,
            taskId: task.id,
            taskNameKo: task.nameKo,
            taskNameEn: task.nameEn,
            traderId: task.traderId,
            traderNameKo: task.traderNameKo,
            kind: "give",
            descriptionKo: obj.descriptionKo,
            count,
            foundInRaid: fir,
            optional: obj.optional,
            kappaRequired: task.kappaRequired,
            optionCount: ids.length,
            sampleItems: ids
              .slice(0, 5)
              .map((id) => neededItemsById[id] ?? getFallbackItemMeta(id)),
          });
        }
      } else if (obj.type === "plantItem" && options.includePlantAndMark) {
        if (ids.length === 1) {
          const itemId = ids[0];
          const agg = getOrCreate(itemId);
          agg.totalCount += count;
          agg.questPlantCount += count;
          if (fir) {
            agg.totalFirCount += count;
            agg.questPlantFirCount += count;
          }
          agg.questBreakdown.push({
            taskId: task.id,
            taskNameKo: task.nameKo,
            taskNameEn: task.nameEn,
            traderId: task.traderId,
            traderNameKo: task.traderNameKo,
            objectiveId: obj.id,
            descriptionKo: obj.descriptionKo,
            kind: "plant",
            count,
            foundInRaid: fir,
            optional: obj.optional,
            kappaRequired: task.kappaRequired,
            isCollector: collectorTask,
          });
        } else if (ids.length > 1) {
          choiceObjectives.push({
            id: `${task.id}:${obj.id}`,
            taskId: task.id,
            taskNameKo: task.nameKo,
            taskNameEn: task.nameEn,
            traderId: task.traderId,
            traderNameKo: task.traderNameKo,
            kind: "plant",
            descriptionKo: obj.descriptionKo,
            count,
            foundInRaid: fir,
            optional: obj.optional,
            kappaRequired: task.kappaRequired,
            optionCount: ids.length,
            sampleItems: ids
              .slice(0, 5)
              .map((id) => neededItemsById[id] ?? getFallbackItemMeta(id)),
          });
        }
      } else if (
        obj.type === "mark" &&
        options.includePlantAndMark &&
        obj.markerItem?.id
      ) {
        const itemId = obj.markerItem.id;
        const agg = getOrCreate(itemId);
        agg.totalCount += count;
        agg.questPlantCount += count;
        agg.questBreakdown.push({
          taskId: task.id,
          taskNameKo: task.nameKo,
          taskNameEn: task.nameEn,
          traderId: task.traderId,
          traderNameKo: task.traderNameKo,
          objectiveId: obj.id,
          descriptionKo: obj.descriptionKo,
          kind: "mark",
          count,
          foundInRaid: false,
          optional: obj.optional,
          kappaRequired: task.kappaRequired,
          isCollector: collectorTask,
        });
      }
    }
  }

  let totalHideoutLevels = 0;
  let remainingHideoutLevels = 0;

  for (const station of hideoutStations) {
    const builtLevel = hideoutLevels[station.id] ?? 0;
    for (const lvl of station.levels) {
      totalHideoutLevels += 1;
      if (lvl.level <= builtLevel) continue;
      remainingHideoutLevels += 1;

      for (const req of lvl.itemRequirements) {
        const agg = getOrCreate(req.itemId);
        agg.totalCount += req.count;
        agg.hideoutCount += req.count;
        if (req.foundInRaid) {
          agg.totalFirCount += req.count;
          agg.hideoutFirCount += req.count;
        }
        agg.hideoutBreakdown.push({
          stationId: station.id,
          stationNameKo: station.nameKo,
          stationNameEn: station.nameEn,
          stationLocalIconPath: station.localIconPath,
          stationImageLink: station.imageLink,
          level: lvl.level,
          count: req.count,
          foundInRaid: req.foundInRaid,
        });
      }
    }
  }

  const items: AggregatedNeededItem[] = [];
  const currencies: AggregatedNeededItem[] = [];
  let totalItemUnits = 0;
  let totalFirUnits = 0;

  for (const entry of map.values()) {
    if (entry.item.isCurrency) {
      currencies.push(entry);
    } else {
      items.push(entry);
      totalItemUnits += entry.totalCount;
      totalFirUnits += entry.totalFirCount;
    }
  }

  items.sort((a, b) => b.totalCount - a.totalCount || a.item.nameKo.localeCompare(b.item.nameKo));
  currencies.sort((a, b) => b.totalCount - a.totalCount);

  return {
    items,
    currencies,
    choiceObjectives,
    stats: {
      remainingQuests,
      totalQuests: options.kappaOnly
        ? tasks.filter((t) => t.kappaRequired).length
        : tasks.length,
      remainingHideoutLevels,
      totalHideoutLevels,
      uniqueItemCount: items.length,
      totalItemUnits,
      totalFirUnits,
      collectorTotalItems,
      collectorRemainingItems,
      collectorTaskCompleted,
    },
  };
}

export function collectPrerequisiteChainIds(
  taskId: string,
  tasksById: Record<string, TarkovTask>,
): string[] {
  const visited = new Set<string>();
  const stack = [taskId];
  while (stack.length > 0) {
    const curr = stack.pop();
    if (!curr || visited.has(curr)) continue;
    visited.add(curr);
    const task = tasksById[curr];
    if (!task) continue;
    for (const pre of task.prerequisites || []) {
      if (!visited.has(pre.taskId)) {
        stack.push(pre.taskId);
      }
    }
  }
  return Array.from(visited);
}

export function formatCurrencyCount(count: number, itemId: string): string {
  const numStr = count.toLocaleString("ko-KR");
  if (itemId === "5449016a4bdc2d6f028b456f") return `${numStr} ₽`;
  if (itemId === "5696686a4bdc2da3298b456a") return `${numStr} $`;
  if (itemId === "569668774bdc2da2298b4568") return `${numStr} €`;
  return numStr;
}
