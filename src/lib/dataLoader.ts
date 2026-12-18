import type {
  HideoutStationSpec,
  ItemBrief,
  MapConfigEntry,
  MapInteriorSpec,
  MapPoiEntry,
  NeededItemMeta,
  TarkovDataset,
  TarkovTask,
  TraderInfo,
} from "../types/tarkov";
import {
  getTraderDisplayIndex,
  sortTasksByProgression,
} from "./questOrganization";

const MAP_DISPLAY_ORDER = [
  "ground-zero",
  "customs",
  "woods",
  "factory",
  "interchange",
  "shoreline",
  "reserve",
  "lighthouse",
  "streets-of-tarkov",
  "the-lab",
  "the-labyrinth",
  "icebreaker",
  "terminal",
];

const svgCache = new Map<string, string>();
const svgPending = new Map<string, Promise<string>>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as T;
}

export async function loadTarkovDataset(): Promise<TarkovDataset> {
  const [
    mapsConfig,
    mapsPoi,
    interiorsFile,
    tasks,
    traders,
    hideoutStations,
    neededItemsById,
    itemsLookupById,
  ] = await Promise.all([
    fetchJson<Record<string, MapConfigEntry>>("/data/maps/maps_config.json"),
    fetchJson<Record<string, MapPoiEntry>>("/data/maps/maps_poi.json"),
    fetchJson<{ maps: Record<string, MapInteriorSpec> }>("/data/maps/interiors.json"),
    fetchJson<TarkovTask[]>("/data/quests/tasks.json"),
    fetchJson<TraderInfo[]>("/data/quests/traders.json"),
    fetchJson<HideoutStationSpec[]>("/data/hideout/hideout.json"),
    fetchJson<Record<string, NeededItemMeta>>("/data/items/needed_items.json"),
    fetchJson<Record<string, ItemBrief>>("/data/quests/items_lookup.json").catch(
      () => ({}) as Record<string, ItemBrief>,
    ),
  ]);

  const canonicalMaps = Object.values(mapsConfig)
    .filter((m) => !m.isVariant)
    .sort((a, b) => {
      const ia = MAP_DISPLAY_ORDER.indexOf(a.canonicalMapKey);
      const ib = MAP_DISPLAY_ORDER.indexOf(b.canonicalMapKey);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.nameEn.localeCompare(b.nameEn);
    });

  const tasksById: Record<string, TarkovTask> = {};
  for (const t of tasks) {
    tasksById[t.id] = t;
  }

  const tradersById: Record<string, TraderInfo> = {};
  for (const tr of traders) {
    tradersById[tr.id] = tr;
  }

  const sortedTraders = [...traders].sort((a, b) => {
    const idxA = getTraderDisplayIndex(a.normalizedName);
    const idxB = getTraderDisplayIndex(b.normalizedName);
    if (idxA !== idxB) return idxA - idxB;
    return a.nameEn.localeCompare(b.nameEn);
  });

  const sortedTasks = sortTasksByProgression(tasks, tasksById, tradersById);

  const hideoutById: Record<string, HideoutStationSpec> = {};
  for (const st of hideoutStations) {
    hideoutById[st.id] = st;
  }

  return {
    mapsConfig,
    canonicalMaps,
    mapsPoi,
    interiors: interiorsFile.maps,
    tasks: sortedTasks,
    tasksById,
    traders: sortedTraders,
    tradersById,
    hideoutStations,
    hideoutById,
    neededItemsById,
    itemsLookupById,
  };
}

export async function loadSvgText(localSvgPath: string): Promise<string> {
  const normalized = localSvgPath.startsWith("/") ? localSvgPath : `/${localSvgPath}`;
  const cached = svgCache.get(normalized);
  if (cached) return cached;

  const existing = svgPending.get(normalized);
  if (existing) return existing;

  const promise = fetch(normalized)
    .then((res) => {
      if (!res.ok) {
        throw new Error(`Failed to load SVG ${normalized}: ${res.status}`);
      }
      return res.text();
    })
    .then((text) => {
      svgCache.set(normalized, text);
      svgPending.delete(normalized);
      return text;
    })
    .catch((err) => {
      svgPending.delete(normalized);
      throw err;
    });

  svgPending.set(normalized, promise);
  return promise;
}

/** Strip outer <svg ...> and </svg> tags while preserving internal <style>, <defs>, and <g> layers. */
export function extractSvgInner(svgText: string): string {
  return svgText
    .replace(/^[\s\S]*?<svg[^>]*>/i, "")
    .replace(/<\/svg>\s*$/i, "");
}
