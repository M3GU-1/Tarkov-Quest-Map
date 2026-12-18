import type { TarkovTask, TaskObjective } from "../types/tarkov";

/**
 * Return the deduplicated list of canonical map keys associated with an objective
 * (union of objective.maps and objective.coordinates).
 */
export function getObjectiveMapKeys(obj: TaskObjective): string[] {
  const keys: string[] = [];
  const seen = new Set<string>();
  for (const m of obj.maps) {
    if (m.canonicalMapKey && !seen.has(m.canonicalMapKey)) {
      seen.add(m.canonicalMapKey);
      keys.push(m.canonicalMapKey);
    }
  }
  for (const c of obj.coordinates) {
    if (c.canonicalMapKey && !seen.has(c.canonicalMapKey)) {
      seen.add(c.canonicalMapKey);
      keys.push(c.canonicalMapKey);
    }
  }
  return keys;
}

/**
 * Return all objectives on a task that explicitly take place on the given map.
 */
export function getTaskObjectivesForMap(
  task: TarkovTask,
  mapKey: string,
): TaskObjective[] {
  return task.objectives.filter((obj) => getObjectiveMapKeys(obj).includes(mapKey));
}

export interface TaskObjectiveProgress {
  doneCount: number;
  totalCount: number;
  requiredDoneCount: number;
  requiredTotalCount: number;
  allRequiredDone: boolean;
  hasAnyProgress: boolean;
}

/**
 * Compute overall sub-objective completion counts across all maps for a task.
 */
export function getTaskObjectiveProgress(
  task: TarkovTask,
  completedObjectiveSet: Set<string>,
  isTaskCompleted = false,
): TaskObjectiveProgress {
  const totalCount = task.objectives.length;
  if (totalCount === 0) {
    return {
      doneCount: 0,
      totalCount: 0,
      requiredDoneCount: 0,
      requiredTotalCount: 0,
      allRequiredDone: false,
      hasAnyProgress: false,
    };
  }
  if (isTaskCompleted) {
    const reqTotal = task.objectives.filter((o) => !o.optional).length;
    return {
      doneCount: totalCount,
      totalCount,
      requiredDoneCount: reqTotal,
      requiredTotalCount: reqTotal,
      allRequiredDone: true,
      hasAnyProgress: true,
    };
  }

  let doneCount = 0;
  let requiredTotalCount = 0;
  let requiredDoneCount = 0;

  for (const obj of task.objectives) {
    const done = completedObjectiveSet.has(obj.id);
    if (done) doneCount += 1;
    if (!obj.optional) {
      requiredTotalCount += 1;
      if (done) requiredDoneCount += 1;
    }
  }

  const allRequiredDone =
    requiredTotalCount > 0 ? requiredDoneCount >= requiredTotalCount : doneCount >= totalCount;

  return {
    doneCount,
    totalCount,
    requiredDoneCount,
    requiredTotalCount,
    allRequiredDone,
    hasAnyProgress: doneCount > 0,
  };
}

export interface TaskMapRemainingState {
  mapObjectives: TaskObjective[];
  mapDoneCount: number;
  mapRemainingCount: number;
  hasRemainingOnMap: boolean;
  remainingCoordCount: number;
  remainingFloors: string[];
  otherRemainingMapKeys: string[];
}

/**
 * Evaluate remaining work for an active quest specifically on `mapKey`, plus any
 * other maps where this quest still has uncompleted objectives.
 */
export function getTaskMapRemainingState(
  task: TarkovTask,
  mapKey: string,
  completedObjectiveSet: Set<string>,
): TaskMapRemainingState {
  const mapObjectives = getTaskObjectivesForMap(task, mapKey);
  let mapDoneCount = 0;
  let mapRemainingRequiredCount = 0;
  let mapRemainingOptionalCount = 0;
  let remainingCoordCount = 0;
  const floorSet = new Set<string>();

  for (const obj of mapObjectives) {
    const done = completedObjectiveSet.has(obj.id);
    if (done) {
      mapDoneCount += 1;
      continue;
    }
    if (obj.optional) {
      mapRemainingOptionalCount += 1;
    } else {
      mapRemainingRequiredCount += 1;
    }
    for (const c of obj.coordinates) {
      if (c.canonicalMapKey !== mapKey) continue;
      remainingCoordCount += 1;
      for (const fl of c.floor || []) {
        floorSet.add(fl);
      }
    }
  }

  const mapRemainingCount = mapRemainingRequiredCount + mapRemainingOptionalCount;

  let hasRemainingOnMap: boolean;
  if (mapObjectives.length > 0) {
    // If the map has required objectives, consider it remaining while any required objective is incomplete;
    // if all map objectives are optional, consider remaining while any optional one is incomplete.
    const mapHasRequired = mapObjectives.some((o) => !o.optional);
    hasRemainingOnMap = mapHasRequired ? mapRemainingRequiredCount > 0 : mapRemainingOptionalCount > 0;
  } else {
    // Fallback if task lists map at task level without per-objective maps (rare)
    const overall = getTaskObjectiveProgress(task, completedObjectiveSet, false);
    hasRemainingOnMap = task.objectives.length === 0 || !overall.allRequiredDone;
  }

  // Determine other maps that still have incomplete objectives on this task
  const otherSet = new Set<string>();
  for (const obj of task.objectives) {
    if (completedObjectiveSet.has(obj.id)) continue;
    for (const mk of getObjectiveMapKeys(obj)) {
      if (mk !== mapKey) otherSet.add(mk);
    }
  }
  const otherRemainingMapKeys = task.maps.filter((mk) => mk !== mapKey && otherSet.has(mk));
  for (const mk of otherSet) {
    if (!otherRemainingMapKeys.includes(mk)) {
      otherRemainingMapKeys.push(mk);
    }
  }

  return {
    mapObjectives,
    mapDoneCount,
    mapRemainingCount,
    hasRemainingOnMap,
    remainingCoordCount,
    remainingFloors: Array.from(floorSet),
    otherRemainingMapKeys,
  };
}
