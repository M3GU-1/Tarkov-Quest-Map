import {
  getCompatibleModIdsForGun,
  getPartBuyPrice,
  type ArsenalDataset,
  type GunEntry,
  type ModSlotSpec,
  type WeaponModEntry,
} from "./arsenalData";

export type OptimizeGoal = "recoil" | "balanced" | "ergo" | "budget";

export interface WeaponOptimizeOptions {
  goal: OptimizeGoal;
  recoilWeight: number; // 0..100 (used when goal === "balanced")
  requireSilencer: boolean;
  includeOptics: boolean;
  includeIronSights: boolean;
  includeMagazine: boolean;
  includeTactical: boolean;
  onlyPurchasable: boolean;
  maxTraderLevel: number;
  includeFlea: boolean;
  basis: "lastLow" | "avg24h";
  pinnedSlots?: Record<string, string | null>;
}

export interface MountedModNode {
  slotPath: string;
  slot: ModSlotSpec;
  mod: WeaponModEntry;
  depth: number;
  children: MountedModNode[];
}

export interface BuildConflictPair {
  aId: string;
  aNameKo: string;
  bId: string;
  bNameKo: string;
  reason: "item" | "slot";
}

export interface EvaluatedWeaponBuild {
  gun: GunEntry;
  nodes: MountedModNode[];
  flatMods: WeaponModEntry[];
  recoilModSum: number;
  recoilVertical: number;
  recoilHorizontal: number;
  ergonomics: number;
  rawErgonomics: number;
  weight: number;
  totalModsCost: number;
  unpricedCount: number;
  hasSilencer: boolean;
  fallbackRequiredCount: number;
  conflicts: BuildConflictPair[];
  solveTimeMs: number;
}

const MAX_DEPTH = 6;
const MAX_BRANCH_NODES = 40;
const MAX_GREEDY_STEPS = 32;

function slotDisplayKo(slot: ModSlotSpec): string {
  const id = slot.nameId.toLowerCase();
  if (id.includes("pistol_grip")) return "권총손잡이";
  if (id.includes("foregrip")) return "전방손잡이";
  if (id.includes("stock")) return "개머리판/버퍼";
  if (id.includes("barrel")) return "총열";
  if (id.includes("handguard")) return "핸드가드";
  if (id.includes("muzzle")) return "총구/소염기/소음기";
  if (id.includes("reciever") || id.includes("receiver")) return "리시버/더스트커버";
  if (id.includes("charge")) return "장전손잡이";
  if (id.includes("gas_block")) return "가스블록";
  if (id.includes("magazine")) return "탄창";
  if (id.includes("scope")) return "조준경/마운트";
  if (id.includes("sight_rear")) return "가늠자";
  if (id.includes("sight_front")) return "가늠쇠";
  if (id.includes("tactical")) return "전술장비";
  if (id.includes("mount")) return "마운트/레일";
  if (id.includes("bipod")) return "양각대";
  return slot.name || slot.nameId;
}

export { slotDisplayKo };

function isSlotOptionalExcluded(slot: ModSlotSpec, opts: WeaponOptimizeOptions): boolean {
  if (slot.required) return false;
  const id = slot.nameId.toLowerCase();
  if (!opts.includeMagazine && id.includes("magazine")) return true;
  if (!opts.includeOptics && id.includes("scope") && !id.includes("mount")) return true;
  if (!opts.includeTactical && (id.includes("tactical") || id.includes("flashlight"))) return true;
  if (!opts.includeIronSights && (id.includes("sight_rear") || id.includes("sight_front"))) {
    return true;
  }
  return false;
}

function isModCategorySkipped(mod: WeaponModEntry, opts: WeaponOptimizeOptions): boolean {
  if (!opts.includeOptics && mod.categoryKey === "optic") return true;
  if (!opts.includeMagazine && mod.categoryKey === "magazine") return true;
  if (!opts.includeTactical && mod.categoryKey === "tactical") return true;
  if (!opts.includeIronSights && mod.categoryKey === "iron_sight") return true;
  return false;
}

function collectFlatNodes(nodes: MountedModNode[], out: MountedModNode[] = []): MountedModNode[] {
  for (const n of nodes) {
    out.push(n);
    if (n.children.length > 0) collectFlatNodes(n.children, out);
  }
  return out;
}

export function detectBuildConflicts(nodes: MountedModNode[]): BuildConflictPair[] {
  const flat = collectFlatNodes(nodes);
  const byId = new Map<string, MountedModNode>();
  for (const n of flat) {
    byId.set(n.mod.id, n);
  }
  const slotIdsPresent = new Set<string>(flat.map((n) => n.slot.nameId));
  const conflicts: BuildConflictPair[] = [];
  const seenPairs = new Set<string>();

  for (const n of flat) {
    for (const cid of n.mod.conflictingItems) {
      const other = byId.get(cid);
      if (!other || other.mod.id === n.mod.id) continue;
      const key = [n.mod.id, other.mod.id].sort().join("|");
      if (seenPairs.has(key)) continue;
      seenPairs.add(key);
      conflicts.push({
        aId: n.mod.id,
        aNameKo: n.mod.shortNameKo || n.mod.nameKo,
        bId: other.mod.id,
        bNameKo: other.mod.shortNameKo || other.mod.nameKo,
        reason: "item",
      });
    }
    for (const cSlotId of n.mod.conflictingSlotIds) {
      if (slotIdsPresent.has(cSlotId)) {
        const blocker = flat.find((x) => x.slot.nameId === cSlotId && x.mod.id !== n.mod.id);
        if (blocker) {
          const key = `slot:${n.mod.id}:${blocker.mod.id}`;
          if (!seenPairs.has(key)) {
            seenPairs.add(key);
            conflicts.push({
              aId: n.mod.id,
              aNameKo: n.mod.shortNameKo || n.mod.nameKo,
              bId: blocker.mod.id,
              bNameKo: blocker.mod.shortNameKo || blocker.mod.nameKo,
              reason: "slot",
            });
          }
        }
      }
    }
  }
  return conflicts;
}

export function evaluateWeaponBuild(
  gun: GunEntry,
  nodes: MountedModNode[],
  priceOpts: { maxTraderLevel: number; includeFlea: boolean; basis: "lastLow" | "avg24h" },
  fallbackRequiredCount = 0,
  solveTimeMs = 0,
): EvaluatedWeaponBuild {
  const flatNodes = collectFlatNodes(nodes);
  const flatMods = flatNodes.map((n) => n.mod);
  let recoilModSum = 0;
  let ergoSum = 0;
  let weightSum = gun.weight;
  let totalModsCost = 0;
  let unpricedCount = 0;
  let hasSilencer = false;

  for (const m of flatMods) {
    recoilModSum += m.recoilModifier;
    ergoSum += m.ergonomics;
    weightSum += m.weight;
    if (m.categoryKey === "silencer") hasSilencer = true;
    const price = getPartBuyPrice(m, priceOpts);
    if (price.priceRUB > 0) {
      totalModsCost += price.priceRUB;
    } else {
      unpricedCount += 1;
    }
  }

  const mult = Math.max(0.05, 1 + recoilModSum);
  const rawErgonomics = Math.round((gun.baseErgonomics + ergoSum) * 10) / 10;
  const ergonomics = Math.max(0, Math.min(100, rawErgonomics));
  const conflicts = detectBuildConflicts(nodes);

  return {
    gun,
    nodes,
    flatMods,
    recoilModSum: Math.round(recoilModSum * 10000) / 10000,
    recoilVertical: Math.round(gun.baseRecoilVertical * mult),
    recoilHorizontal: Math.round(gun.baseRecoilHorizontal * mult),
    ergonomics,
    rawErgonomics,
    weight: Math.round(weightSum * 100) / 100,
    totalModsCost,
    unpricedCount,
    hasSilencer,
    fallbackRequiredCount,
    conflicts,
    solveTimeMs,
  };
}

interface SubtreePlan {
  score: number;
  recoilModSum: number;
  ergoSum: number;
  cost: number;
  nodes: MountedModNode[];
  fallbackCount: number;
  hasSilencer: boolean;
}

function scoreSubtree(
  recoilModSum: number,
  ergoSum: number,
  cost: number,
  opts: WeaponOptimizeOptions,
): number {
  const recoilPts = -recoilModSum * 100; // higher is better (e.g. -0.30 -> +30)
  if (opts.goal === "recoil") {
    return recoilPts * 100 + ergoSum * 0.25 - cost * 0.0000001;
  }
  if (opts.goal === "ergo") {
    return ergoSum * 100 + recoilPts * 1.0 - cost * 0.0000001;
  }
  if (opts.goal === "budget") {
    const perf = recoilPts * 2.2 + ergoSum * 0.65;
    return perf - cost / 18_000;
  }
  // balanced
  const wRec = Math.max(0, Math.min(100, opts.recoilWeight)) / 100;
  const wErg = 1 - wRec;
  return recoilPts * (2.6 * wRec) + ergoSum * (1.25 * wErg) - cost * 0.00000005;
}

const EMPTY_PLAN: SubtreePlan = {
  score: 0,
  recoilModSum: 0,
  ergoSum: 0,
  cost: 0,
  nodes: [],
  fallbackCount: 0,
  hasSilencer: false,
};

function repathNode(node: MountedModNode, slotPath: string, slot: ModSlotSpec): MountedModNode {
  return {
    ...node,
    slotPath,
    slot,
    children: node.children.map((child) =>
      repathNode(child, `${slotPath}/${child.slot.nameId}`, child.slot),
    ),
  };
}

interface ForbiddenContext {
  items: Set<string>;
  slots: Set<string>;
  key: string;
}

const EMPTY_FORBIDDEN: ForbiddenContext = {
  items: new Set<string>(),
  slots: new Set<string>(),
  key: "",
};

function makeForbiddenKey(items: Set<string>, slots: Set<string>): string {
  if (items.size === 0 && slots.size === 0) return "";
  const itemPart = items.size > 0 ? Array.from(items).sort().join(",") : "";
  const slotPart = slots.size > 0 ? Array.from(slots).sort().join(",") : "";
  return `${itemPart}#${slotPart}`;
}

function extendForbidden(
  parent: ForbiddenContext,
  mod: WeaponModEntry,
  conflictAdj: Map<string, Set<string>>,
  gunReachableIds: Set<string>,
): ForbiddenContext {
  const extraItems = conflictAdj.get(mod.id);
  let nextItems: Set<string> | null = null;
  if (extraItems) {
    for (const cid of extraItems) {
      if (!gunReachableIds.has(cid) || parent.items.has(cid)) continue;
      if (!nextItems) nextItems = new Set(parent.items);
      nextItems.add(cid);
    }
  }

  let nextSlots: Set<string> | null = null;
  if (mod.conflictingSlotIds.length > 0) {
    for (const sid of mod.conflictingSlotIds) {
      if (parent.slots.has(sid)) continue;
      if (!nextSlots) nextSlots = new Set(parent.slots);
      nextSlots.add(sid);
    }
  }

  if (!nextItems && !nextSlots) return parent;
  const items = nextItems ?? parent.items;
  const slots = nextSlots ?? parent.slots;
  return { items, slots, key: makeForbiddenKey(items, slots) };
}

function solveSingleRun(
  gun: GunEntry,
  arsenal: ArsenalDataset,
  opts: WeaponOptimizeOptions,
  bannedIds: Set<string>,
  conflictAdj: Map<string, Set<string>>,
  gunReachableIds: Set<string>,
  modCanHaveSilencer: (modId: string, depth: number) => boolean,
): { nodes: MountedModNode[]; fallbackRequiredCount: number; hasSilencer: boolean } {
  const priceOpts = {
    maxTraderLevel: opts.maxTraderLevel,
    includeFlea: opts.includeFlea,
    basis: opts.basis,
  };
  const priceCache = new Map<string, number>();
  const getCost = (m: WeaponModEntry): number => {
    const cached = priceCache.get(m.id);
    if (cached !== undefined) return cached;
    const p = getPartBuyPrice(m, priceOpts).priceRUB;
    priceCache.set(m.id, p);
    return p;
  };

  // Only bypass memoization on subtrees that contain a pinned slot path
  const pinnedPaths = Object.keys(opts.pinnedSlots ?? {});
  const hasPinnedInsideCache = new Map<string, boolean>();
  const hasPinnedInside = (slotPath: string): boolean => {
    if (pinnedPaths.length === 0) return false;
    const cached = hasPinnedInsideCache.get(slotPath);
    if (cached !== undefined) return cached;
    const prefix = `${slotPath}/`;
    const found = pinnedPaths.some((p) => p === slotPath || p.startsWith(prefix));
    hasPinnedInsideCache.set(slotPath, found);
    return found;
  };
  const memo = new Map<string, SubtreePlan | null>();

  const evalModSubtree = (
    mod: WeaponModEntry,
    slot: ModSlotSpec,
    slotPath: string,
    depth: number,
    wantSilencer: boolean,
    visitedPath: Set<string>,
    forbidden: ForbiddenContext,
  ): SubtreePlan | null => {
    if (
      bannedIds.has(mod.id) ||
      forbidden.items.has(mod.id) ||
      visitedPath.has(mod.id) ||
      depth > MAX_DEPTH
    ) {
      return null;
    }

    if (wantSilencer && !modCanHaveSilencer(mod.id, depth)) {
      return null;
    }

    const canMemo = !hasPinnedInside(slotPath);
    const memoKey = canMemo
      ? mod.slots.length === 0
        ? `${mod.id}|leaf|${wantSilencer ? 1 : 0}`
        : `${mod.id}|${depth}|${wantSilencer ? 1 : 0}|${forbidden.key}`
      : "";

    const modIsSilencer = mod.categoryKey === "silencer";
    const needSilFromChildren = wantSilencer && !modIsSilencer;

    if (canMemo && memo.has(memoKey)) {
      const cached = memo.get(memoKey);
      if (!cached) return null;
      // Only attach this slot reference; full recursive repath runs once on the winning tree
      const rootNode = cached.nodes[0];
      return {
        ...cached,
        nodes: [{ ...rootNode, slotPath, slot }],
      };
    }

    const nextForbidden =
      mod.slots.length > 0
        ? extendForbidden(forbidden, mod, conflictAdj, gunReachableIds)
        : forbidden;

    visitedPath.add(mod.id);
    const childrenBundle = solveSlotList(
      mod.slots,
      slotPath,
      depth + 1,
      needSilFromChildren,
      visitedPath,
      nextForbidden,
    );
    visitedPath.delete(mod.id);

    if (!childrenBundle) {
      if (canMemo) memo.set(memoKey, null);
      return null;
    }

    const modCost = getCost(mod);
    const totalRec = mod.recoilModifier + childrenBundle.recoilModSum;
    const totalErg = mod.ergonomics + childrenBundle.ergoSum;
    const totalCost = modCost + childrenBundle.cost;
    const hasSil = modIsSilencer || childrenBundle.hasSilencer;

    if (wantSilencer && !hasSil) {
      if (canMemo) memo.set(memoKey, null);
      return null;
    }

    const plan: SubtreePlan = {
      score: scoreSubtree(totalRec, totalErg, totalCost, opts),
      recoilModSum: totalRec,
      ergoSum: totalErg,
      cost: totalCost,
      fallbackCount: childrenBundle.fallbackCount,
      hasSilencer: hasSil,
      nodes: [
        {
          slotPath,
          slot,
          mod,
          depth,
          children: childrenBundle.children,
        },
      ],
    };
    if (canMemo) memo.set(memoKey, plan);
    return plan;
  };

  const solveSlotOptions = (
    slot: ModSlotSpec,
    slotPath: string,
    depth: number,
    wantSilencer: boolean,
    visitedPath: Set<string>,
    forbidden: ForbiddenContext,
  ): SubtreePlan | null => {
    const pinnedVal = opts.pinnedSlots?.[slotPath];
    if (pinnedVal === null) {
      if (wantSilencer || slot.required) return null;
      return EMPTY_PLAN;
    }
    if (forbidden.slots.has(slot.nameId)) {
      return wantSilencer || slot.required ? null : EMPTY_PLAN;
    }
    if (typeof pinnedVal === "string") {
      const pinnedMod = arsenal.modsById[pinnedVal];
      if (!pinnedMod || !slot.allowedItems.includes(pinnedVal)) return null;
      return evalModSubtree(pinnedMod, slot, slotPath, depth, wantSilencer, visitedPath, forbidden);
    }

    if (isSlotOptionalExcluded(slot, opts) && !wantSilencer) {
      return EMPTY_PLAN;
    }

    const allowedMods = slot.allowedItems
      .map((id) => arsenal.modsById[id])
      .filter(
        (m): m is WeaponModEntry =>
          Boolean(m) && !bannedIds.has(m.id) && !forbidden.items.has(m.id),
      );

    let candidates = allowedMods.filter((m) => wantSilencer || !isModCategorySkipped(m, opts));
    let usedFallback = false;

    if (opts.onlyPurchasable) {
      const buyable = candidates.filter((m) => getCost(m) > 0);
      if (buyable.length > 0) {
        candidates = buyable;
      } else if (slot.required) {
        usedFallback = true;
      } else if (!wantSilencer) {
        return EMPTY_PLAN;
      }
    }

    let best: SubtreePlan | null = slot.required || wantSilencer ? null : EMPTY_PLAN;

    for (const cand of candidates) {
      const p = evalModSubtree(cand, slot, slotPath, depth, wantSilencer, visitedPath, forbidden);
      if (!p) continue;
      const adjustedFallback = p.fallbackCount + (usedFallback ? 1 : 0);
      if (!best || p.score > best.score) {
        best = { ...p, fallbackCount: adjustedFallback };
      }
    }

    // If required slot failed completely with purchasable constraint, retry all allowed
    if (!best && slot.required && opts.onlyPurchasable) {
      for (const cand of allowedMods) {
        const p = evalModSubtree(cand, slot, slotPath, depth, wantSilencer, visitedPath, forbidden);
        if (!p) continue;
        if (!best || p.score > best.score) {
          best = { ...p, fallbackCount: p.fallbackCount + 1 };
        }
      }
    }

    return best;
  };

  const solveSlotList = (
    slots: ModSlotSpec[],
    parentPath: string,
    depth: number,
    requireSilencerHere: boolean,
    visitedPath: Set<string>,
    forbidden: ForbiddenContext,
  ): {
    recoilModSum: number;
    ergoSum: number;
    cost: number;
    children: MountedModNode[];
    fallbackCount: number;
    hasSilencer: boolean;
  } | null => {
    if (slots.length === 0 || depth > MAX_DEPTH) {
      if (requireSilencerHere) return null;
      return {
        recoilModSum: 0,
        ergoSum: 0,
        cost: 0,
        children: [],
        fallbackCount: 0,
        hasSilencer: false,
      };
    }

    const noSilPlans: (SubtreePlan | null)[] = slots.map((s) =>
      solveSlotOptions(s, `${parentPath}/${s.nameId}`, depth, false, visitedPath, forbidden),
    );

    if (!requireSilencerHere) {
      let totalRec = 0;
      let totalErg = 0;
      let totalCost = 0;
      let fallbackCount = 0;
      let hasSil = false;
      const children: MountedModNode[] = [];
      for (const p of noSilPlans) {
        if (!p) return null;
        totalRec += p.recoilModSum;
        totalErg += p.ergoSum;
        totalCost += p.cost;
        fallbackCount += p.fallbackCount;
        if (p.hasSilencer) hasSil = true;
        children.push(...p.nodes);
      }
      return { recoilModSum: totalRec, ergoSum: totalErg, cost: totalCost, children, fallbackCount, hasSilencer: hasSil };
    }

    // Already got a silencer naturally?
    const allValidNoSil = noSilPlans.every((p) => p !== null);
    if (allValidNoSil && noSilPlans.some((p) => p!.hasSilencer)) {
      let totalRec = 0;
      let totalErg = 0;
      let totalCost = 0;
      let fallbackCount = 0;
      const children: MountedModNode[] = [];
      for (const p of noSilPlans) {
        totalRec += p!.recoilModSum;
        totalErg += p!.ergoSum;
        totalCost += p!.cost;
        fallbackCount += p!.fallbackCount;
        children.push(...p!.nodes);
      }
      return { recoilModSum: totalRec, ergoSum: totalErg, cost: totalCost, children, fallbackCount, hasSilencer: true };
    }

    // Otherwise try forcing silencer requirement onto each slot one by one, pick highest total score
    let bestCombo: {
      score: number;
      recoilModSum: number;
      ergoSum: number;
      cost: number;
      children: MountedModNode[];
      fallbackCount: number;
      hasSilencer: boolean;
    } | null = null;

    for (let i = 0; i < slots.length; i++) {
      // Skip slots that cannot hold any silencer at this depth
      if (!slots[i].allowedItems.some((aid) => modCanHaveSilencer(aid, depth))) continue;
      // All other slots must be valid without forcing silencer
      let othersOk = true;
      for (let j = 0; j < slots.length; j++) {
        if (i !== j && !noSilPlans[j]) {
          othersOk = false;
          break;
        }
      }
      if (!othersOk) continue;
      const silPlan = solveSlotOptions(
        slots[i],
        `${parentPath}/${slots[i].nameId}`,
        depth,
        true,
        visitedPath,
        forbidden,
      );
      if (!silPlan) continue;

      let totalRec = silPlan.recoilModSum;
      let totalErg = silPlan.ergoSum;
      let totalCost = silPlan.cost;
      let fallbackCount = silPlan.fallbackCount;
      const children: MountedModNode[] = [...silPlan.nodes];
      for (let j = 0; j < slots.length; j++) {
        if (i === j) continue;
        const p = noSilPlans[j]!;
        totalRec += p.recoilModSum;
        totalErg += p.ergoSum;
        totalCost += p.cost;
        fallbackCount += p.fallbackCount;
        children.push(...p.nodes);
      }
      const sc = scoreSubtree(totalRec, totalErg, totalCost, opts);
      if (!bestCombo || sc > bestCombo.score) {
        bestCombo = {
          score: sc,
          recoilModSum: totalRec,
          ergoSum: totalErg,
          cost: totalCost,
          children,
          fallbackCount,
          hasSilencer: true,
        };
      }
    }

    return bestCombo;
  };

  const visited = new Set<string>([gun.id]);
  let result = solveSlotList(gun.slots, "root", 1, opts.requireSilencer, visited, EMPTY_FORBIDDEN);

  // If requireSilencer is impossible for this weapon, gracefully fall back to unsuppressed build
  if (!result && opts.requireSilencer) {
    result = solveSlotList(gun.slots, "root", 1, false, visited, EMPTY_FORBIDDEN);
  }

  return {
    nodes: result
      ? result.children.map((cn) => repathNode(cn, `root/${cn.slot.nameId}`, cn.slot))
      : [],
    fallbackRequiredCount: result?.fallbackCount ?? 0,
    hasSilencer: result?.hasSilencer ?? false,
  };
}

export function optimizeWeaponBuild(
  gun: GunEntry,
  arsenal: ArsenalDataset,
  opts: WeaponOptimizeOptions,
): EvaluatedWeaponBuild {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const priceOpts = {
    maxTraderLevel: opts.maxTraderLevel,
    includeFlea: opts.includeFlea,
    basis: opts.basis,
  };

  // Precompute reachable mod set and symmetric conflict adjacency restricted to this gun
  const gunReachableIds = getCompatibleModIdsForGun(gun.id, arsenal);
  const pinnedIds = new Set<string>(
    Object.values(opts.pinnedSlots ?? {}).filter((v): v is string => typeof v === "string"),
  );

  const conflictAdj = new Map<string, Set<string>>();
  const addEdge = (a: string, b: string) => {
    if (a === b || !gunReachableIds.has(a) || !gunReachableIds.has(b)) return;
    let sa = conflictAdj.get(a);
    if (!sa) {
      sa = new Set();
      conflictAdj.set(a, sa);
    }
    sa.add(b);
  };
  for (const id of gunReachableIds) {
    const m = arsenal.modsById[id];
    if (!m) continue;
    for (const cid of m.conflictingItems) {
      addEdge(m.id, cid);
      addEdge(cid, m.id);
    }
  }
  const allConflictsOf = (targetId: string): string[] =>
    Array.from(conflictAdj.get(targetId) ?? []);

  // Precompute whether a mod subtree can reach any silencer at a given depth
  const silMemo = new Map<string, boolean>();
  const modCanHaveSilencer = (modId: string, depth: number): boolean => {
    if (depth > MAX_DEPTH) return false;
    const key = `${modId}|${depth}`;
    const cached = silMemo.get(key);
    if (cached !== undefined) return cached;
    const m = arsenal.modsById[modId];
    if (!m) {
      silMemo.set(key, false);
      return false;
    }
    if (m.categoryKey === "silencer") {
      silMemo.set(key, true);
      return true;
    }
    let ok = false;
    for (const s of m.slots) {
      for (const aid of s.allowedItems) {
        if (modCanHaveSilencer(aid, depth + 1)) {
          ok = true;
          break;
        }
      }
      if (ok) break;
    }
    silMemo.set(key, ok);
    return ok;
  };

  const scoreEval = (ev: EvaluatedWeaponBuild) =>
    scoreSubtree(
      ev.recoilModSum,
      ev.rawErgonomics - gun.baseErgonomics,
      ev.totalModsCost,
      opts,
    );

  const first = solveSingleRun(
    gun,
    arsenal,
    opts,
    new Set(),
    conflictAdj,
    gunReachableIds,
    modCanHaveSilencer,
  );
  let bestEval = evaluateWeaponBuild(gun, first.nodes, priceOpts, first.fallbackRequiredCount, 0);

  if (bestEval.conflicts.length > 0) {
    // Helper: pick highest-degree conflict pair that can still be resolved without banning pinned IDs
    const pickTopConflictPair = (build: EvaluatedWeaponBuild) => {
      const deg = new Map<string, number>();
      for (const c of build.conflicts) {
        deg.set(c.aId, (deg.get(c.aId) ?? 0) + 1);
        deg.set(c.bId, (deg.get(c.bId) ?? 0) + 1);
      }
      let bestPair: BuildConflictPair | null = null;
      let bestWeight = -1;
      for (const c of build.conflicts) {
        if (pinnedIds.has(c.aId) && pinnedIds.has(c.bId)) continue;
        const w = (deg.get(c.aId) ?? 0) + (deg.get(c.bId) ?? 0);
        if (w > bestWeight) {
          bestWeight = w;
          bestPair = c;
        }
      }
      if (!bestPair) return null;
      const da = deg.get(bestPair.aId) ?? 1;
      const db = deg.get(bestPair.bId) ?? 1;
      return da >= db
        ? { primary: bestPair.aId, secondary: bestPair.bId }
        : { primary: bestPair.bId, secondary: bestPair.aId };
    };

    const considerValid = (ev: EvaluatedWeaponBuild) => {
      const sc = scoreEval(ev);
      if (!bestValid || sc > bestValidScore) {
        bestValid = ev;
        bestValidScore = sc;
      }
    };

    let bestValid: EvaluatedWeaponBuild | null = null;
    let bestValidScore = -Infinity;

    // 1. 3-pass greedy conflict repair (primary ban, secondary ban, combo-keep group ban)
    const tryGreedyRepair = (mode: "primary" | "secondary" | "comboKeep") => {
      const bans = new Set<string>();
      for (let step = 0; step < MAX_GREEDY_STEPS; step++) {
        const run = solveSingleRun(
          gun,
          arsenal,
          opts,
          bans,
          conflictAdj,
          gunReachableIds,
          modCanHaveSilencer,
        );
        if (run.nodes.length === 0) break;
        const ev = evaluateWeaponBuild(gun, run.nodes, priceOpts, run.fallbackRequiredCount, 0);
        if (ev.conflicts.length === 0) {
          considerValid(ev);
          break;
        }
        const pair = pickTopConflictPair(ev);
        if (!pair) break;
        const { primary, secondary } = pair;

        let changed = false;
        if (mode === "comboKeep") {
          const confP = allConflictsOf(primary).filter((cid) => !pinnedIds.has(cid));
          const primaryGroupHasPinned = allConflictsOf(primary).some((cid) => pinnedIds.has(cid));
          const canKeepPrimary =
            pinnedIds.has(primary) || (confP.length >= 3 && !primaryGroupHasPinned);
          if (canKeepPrimary) {
            for (const cid of confP) {
              if (!bans.has(cid)) {
                bans.add(cid);
                changed = true;
              }
            }
          }
          if (!changed) {
            const confS = allConflictsOf(secondary).filter((cid) => !pinnedIds.has(cid));
            if (pinnedIds.has(secondary)) {
              for (const cid of confS) {
                if (!bans.has(cid)) {
                  bans.add(cid);
                  changed = true;
                }
              }
            }
          }
        }

        if (!changed) {
          const order = mode === "secondary" ? [secondary, primary] : [primary, secondary];
          for (const pick of order) {
            if (!pinnedIds.has(pick) && !bans.has(pick)) {
              bans.add(pick);
              changed = true;
              break;
            }
          }
        }
        if (!changed) break;
      }
    };

    tryGreedyRepair("primary");
    tryGreedyRepair("secondary");
    tryGreedyRepair("comboKeep");

    // 2. Best-First Branch-and-Bound protecting pinnedIds
    const frontier: { bans: Set<string>; estScore: number }[] = [];
    const seenBanKeys = new Set<string>();
    const enqueue = (nextBans: Set<string>, estScore: number) => {
      const key = Array.from(nextBans).sort().join(",");
      if (!seenBanKeys.has(key)) {
        seenBanKeys.add(key);
        frontier.push({ bans: nextBans, estScore });
      }
    };

    const enqueueBranches = (
      build: EvaluatedWeaponBuild,
      baseBans: Set<string>,
      parentScore: number,
    ) => {
      const pair = pickTopConflictPair(build);
      if (!pair) return;
      const { primary, secondary } = pair;

      if (!pinnedIds.has(primary) && !baseBans.has(primary)) {
        const b1 = new Set(baseBans);
        b1.add(primary);
        enqueue(b1, parentScore - 0.0001);
      }

      if (!pinnedIds.has(secondary) && !baseBans.has(secondary)) {
        const b2 = new Set(baseBans);
        b2.add(secondary);
        enqueue(b2, parentScore - 0.0001);
      }

      // For combo items blocking >=3 parts (or pinned items like CQR AR15), also explore keeping in 1 step
      const confPAll = allConflictsOf(primary);
      const canKeepP =
        pinnedIds.has(primary) ||
        (confPAll.length >= 3 && !confPAll.some((cid) => pinnedIds.has(cid)));
      if (canKeepP) {
        const keepP = new Set(baseBans);
        let added = false;
        for (const cid of confPAll) {
          if (!pinnedIds.has(cid) && !keepP.has(cid)) {
            keepP.add(cid);
            added = true;
          }
        }
        if (added) enqueue(keepP, parentScore - 0.0002);
      }

      if (pinnedIds.has(secondary)) {
        const confSAll = allConflictsOf(secondary);
        const keepS = new Set(baseBans);
        let added = false;
        for (const cid of confSAll) {
          if (!pinnedIds.has(cid) && !keepS.has(cid)) {
            keepS.add(cid);
            added = true;
          }
        }
        if (added) enqueue(keepS, parentScore - 0.0002);
      }
    };

    enqueueBranches(bestEval, new Set(), scoreEval(bestEval));
    let expanded = 0;

    while (frontier.length > 0 && expanded < MAX_BRANCH_NODES) {
      frontier.sort((a, b) => b.estScore - a.estScore);
      const item = frontier.shift()!;
      if (bestValid && item.estScore < bestValidScore - 1e-6) break;
      expanded += 1;
      const run = solveSingleRun(
        gun,
        arsenal,
        opts,
        item.bans,
        conflictAdj,
        gunReachableIds,
        modCanHaveSilencer,
      );
      if (run.nodes.length === 0) continue;
      const ev = evaluateWeaponBuild(gun, run.nodes, priceOpts, run.fallbackRequiredCount, 0);
      const sc = scoreEval(ev);
      if (ev.conflicts.length === 0) {
        considerValid(ev);
      } else if ((!bestValid || sc > bestValidScore) && frontier.length < MAX_BRANCH_NODES * 3) {
        enqueueBranches(ev, item.bans, sc);
      }
    }

    if (bestValid) bestEval = bestValid;
  }

  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return {
    ...bestEval,
    solveTimeMs: Math.round((t1 - t0) * 10) / 10,
  };
}

export function buildDefaultPresetTree(
  gun: GunEntry,
  arsenal: ArsenalDataset,
): MountedModNode[] {
  const remaining = new Set<string>(gun.defaultPresetPartIds);
  const walk = (slots: ModSlotSpec[], parentPath: string, depth: number): MountedModNode[] => {
    if (depth > MAX_DEPTH) return [];
    const out: MountedModNode[] = [];
    for (const s of slots) {
      const matchId = s.allowedItems.find((aid) => remaining.has(aid));
      if (!matchId) continue;
      const mod = arsenal.modsById[matchId];
      if (!mod) continue;
      remaining.delete(matchId);
      out.push({
        slotPath: `${parentPath}/${s.nameId}`,
        slot: s,
        mod,
        depth,
        children: walk(mod.slots, `${parentPath}/${s.nameId}`, depth + 1),
      });
    }
    return out;
  };
  return walk(gun.slots, "root", 1);
}

export function compareOptimizationPresets(
  gun: GunEntry,
  arsenal: ArsenalDataset,
  baseOpts: Omit<WeaponOptimizeOptions, "goal">,
): {
  recoil: EvaluatedWeaponBuild;
  balanced: EvaluatedWeaponBuild;
  ergo: EvaluatedWeaponBuild;
} {
  return {
    recoil: optimizeWeaponBuild(gun, arsenal, { ...baseOpts, goal: "recoil" }),
    balanced: optimizeWeaponBuild(gun, arsenal, { ...baseOpts, goal: "balanced" }),
    ergo: optimizeWeaponBuild(gun, arsenal, { ...baseOpts, goal: "ergo" }),
  };
}
