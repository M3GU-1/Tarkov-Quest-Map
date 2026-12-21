import type {
  FleaMarketItem,
  LockLocationRef,
  TarkovTask,
} from "../types/tarkov";

export interface RaidPrepKeyEntry {
  keyId: string;
  nameKo: string;
  nameEn: string;
  iconLink?: string;
  wikiLink?: string;
  questNames: string[];
  questIds: string[];
  lockLocations: LockLocationRef[];
  needsPower: boolean;
  fleaPriceRub: number | null;
}

export interface RaidPrepBringItem {
  itemId: string;
  nameKo: string;
  nameEn: string;
  iconLink?: string;
  count: number;
  kind: "marker" | "plant" | "questItem";
  questNames: string[];
}

export interface RaidPrepCondition {
  id: string;
  category: "time" | "gear" | "extract" | "power" | "boss";
  labelKo: string;
  questNameKo: string;
  taskId: string;
}

export interface MapRaidPrepSummary {
  keys: RaidPrepKeyEntry[];
  bringItems: RaidPrepBringItem[];
  conditions: RaidPrepCondition[];
  totalChecklistItems: number;
}

function getNumericCount(conditions: Record<string, unknown>): number {
  const raw = conditions?.count;
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return Math.floor(raw);
  }
  return 1;
}

export function buildMapRaidPrep(
  mapKey: string,
  mapActiveTasks: TarkovTask[],
  completedObjectiveSet: Set<string>,
  marketItemsById?: Record<string, FleaMarketItem>,
): MapRaidPrepSummary {
  const keyMap = new Map<string, RaidPrepKeyEntry>();
  const bringMap = new Map<string, RaidPrepBringItem>();
  const conditions: RaidPrepCondition[] = [];
  const seenCond = new Set<string>();

  for (const task of mapActiveTasks) {
    const remainingObjs = task.objectives.filter((o) => !completedObjectiveSet.has(o.id));
    if (remainingObjs.length === 0) continue;

    // 1. Aggregate required keys for remaining objectives on this map
    const mapKeyGroups = (task.neededKeys ?? []).filter((nk) => nk.canonicalMapKey === mapKey);
    const taskHasRemainingOnMap = remainingObjs.some(
      (o) =>
        o.maps.length === 0 ||
        o.maps.some((m) => m.canonicalMapKey === mapKey) ||
        o.coordinates.some((c) => c.canonicalMapKey === mapKey),
    );
    if (taskHasRemainingOnMap) {
      for (const grp of mapKeyGroups) {
        for (const k of grp.keys) {
          const market = marketItemsById?.[k.id];
          const fleaPrice =
            market && !market.isNoFlea
              ? market.lastLowPrice || market.avg24hPrice || null
              : null;
          const existing = keyMap.get(k.id);
          if (existing) {
            if (!existing.questIds.includes(task.id)) {
              existing.questIds.push(task.id);
              existing.questNames.push(task.nameKo);
            }
            if (existing.fleaPriceRub === null && fleaPrice !== null) {
              existing.fleaPriceRub = fleaPrice;
            }
          } else {
            keyMap.set(k.id, {
              keyId: k.id,
              nameKo: k.nameKo || k.nameEn,
              nameEn: k.nameEn,
              iconLink: k.iconLink || market?.iconLink,
              wikiLink: k.wikiLink,
              questIds: [task.id],
              questNames: [task.nameKo],
              lockLocations: k.lockLocations ?? [],
              needsPower: (k.lockLocations ?? []).some((l) => l.needsPower),
              fleaPriceRub: fleaPrice,
            });
          }
        }
      }
    }

    // 2. Aggregate markers / plant items / quest items & special conditions
    for (const obj of remainingObjs) {
      const relevant =
        obj.maps.length === 0 ||
        obj.maps.some((m) => m.canonicalMapKey === mapKey) ||
        obj.coordinates.some((c) => c.canonicalMapKey === mapKey);
      if (!relevant) continue;

      const count = getNumericCount(obj.conditions ?? {});

      if (obj.markerItem) {
        const key = `marker:${obj.markerItem.id}`;
        const prev = bringMap.get(key);
        if (prev) {
          prev.count += count;
          if (!prev.questNames.includes(task.nameKo)) prev.questNames.push(task.nameKo);
        } else {
          bringMap.set(key, {
            itemId: obj.markerItem.id,
            nameKo: obj.markerItem.nameKo || obj.markerItem.nameEn,
            nameEn: obj.markerItem.nameEn,
            iconLink: obj.markerItem.iconLink,
            count,
            kind: "marker",
            questNames: [task.nameKo],
          });
        }
      } else if (obj.type === "plantItem" && obj.itemIds.length > 0) {
        for (const itemId of obj.itemIds) {
          const market = marketItemsById?.[itemId];
          const key = `plant:${itemId}`;
          const prev = bringMap.get(key);
          if (prev) {
            prev.count += count;
            if (!prev.questNames.includes(task.nameKo)) prev.questNames.push(task.nameKo);
          } else {
            bringMap.set(key, {
              itemId,
              nameKo: market?.nameKo || itemId.slice(-6),
              nameEn: market?.nameEn || itemId,
              iconLink: market?.iconLink,
              count,
              kind: "plant",
              questNames: [task.nameKo],
            });
          }
        }
      } else if (obj.questItem) {
        const key = `quest:${obj.questItem.id}`;
        if (!bringMap.has(key)) {
          bringMap.set(key, {
            itemId: obj.questItem.id,
            nameKo: obj.questItem.nameKo || obj.questItem.nameEn,
            nameEn: obj.questItem.nameEn,
            iconLink: obj.questItem.iconLink,
            count: 1,
            kind: "questItem",
            questNames: [task.nameKo],
          });
        }
      }

      const descLow = `${obj.descriptionEn} ${obj.descriptionKo}`.toLowerCase();
      const pushCond = (
        category: RaidPrepCondition["category"],
        labelKo: string,
      ) => {
        const ck = `${task.id}:${category}:${labelKo}`;
        if (seenCond.has(ck)) return;
        seenCond.add(ck);
        conditions.push({
          id: ck,
          category,
          labelKo,
          questNameKo: task.nameKo,
          taskId: task.id,
        });
      };

      if (
        /21:00|22:00|05:00|06:00|07:00|night|야간|밤/.test(descLow)
      ) {
        pushCond("time", "야간/시간대 제한");
      }
      if (/survive and extract|생존.*탈출|탈출/.test(descLow) && obj.type === "extract") {
        pushCond("extract", "생존 탈출 필요");
      }
      if (/wearing|equipped|vest|helmet|backpack|balaclava|ushanka|scav vest|착용|장비|조끼|모자|헬멧/.test(descLow)) {
        pushCond("gear", "특수 장비 착용 조건");
      }
      if (/power|switch|전원|전력|스위치/.test(descLow)) {
        pushCond("power", "전력 스위치 작동 필요");
      }
      if (/boss|reshala|killa|tagilla|sanitar|glukhar|shturman|kaban|kollontay|goons|보스|컬티스트/.test(descLow)) {
        pushCond("boss", "보스/세력 교전 조건");
      }
    }
  }

  const keys = Array.from(keyMap.values()).sort((a, b) => a.nameKo.localeCompare(b.nameKo, "ko"));
  const bringItems = Array.from(bringMap.values()).sort((a, b) => {
    const order = { marker: 0, plant: 1, questItem: 2 };
    return order[a.kind] - order[b.kind] || a.nameKo.localeCompare(b.nameKo, "ko");
  });

  return {
    keys,
    bringItems,
    conditions,
    totalChecklistItems: keys.length + bringItems.filter((b) => b.kind !== "questItem").length,
  };
}
