import type { MarketGameMode, TraderBuyOffer } from "../types/tarkov";
import {
  fetchRawMarketBundle,
  type RawMarketBundle,
  type RawModSlot,
} from "./fleaMarket";

export type ModCategoryKey =
  | "foregrip"
  | "pistol_grip"
  | "stock"
  | "silencer"
  | "muzzle"
  | "muzzle_adapter"
  | "handguard"
  | "barrel"
  | "magazine"
  | "receiver"
  | "charging_handle"
  | "gas_block"
  | "mount"
  | "optic"
  | "iron_sight"
  | "tactical"
  | "other";

export type GunClassKey =
  | "ar"
  | "carbine"
  | "smg"
  | "dmr"
  | "sniper"
  | "shotgun"
  | "lmg"
  | "pistol"
  | "special";

export interface ModSlotSpec {
  id: string;
  name: string;
  nameId: string;
  required: boolean;
  allowedItems: string[];
}

export interface AmmoEntry {
  id: string;
  normalizedName: string;
  nameKo: string;
  nameEn: string;
  shortNameKo: string;
  shortNameEn: string;
  iconLink: string;
  inspectImageLink: string;
  image512pxLink: string;
  descriptionKo: string;
  wikiLink: string | null;
  caliber: string;
  caliberLabel: string;
  damage: number;
  projectileCount: number;
  totalDamage: number;
  penetrationPower: number;
  armorDamage: number;
  fragmentationChance: number;
  ricochetChance: number;
  initialSpeed: number;
  recoilModifier: number;
  accuracyModifier: number;
  heavyBleedModifier: number;
  lightBleedModifier: number;
  durabilityBurnFactor: number;
  heatFactor: number;
  weight: number;
  tracer: boolean;
  tracerColor: string | null;
  isNoFlea: boolean;
  buyFromTrader: TraderBuyOffer[];
  lastLowPrice: number | null;
  avg24hPrice: number | null;
  armorRatings: [number, number, number, number, number, number];
}

export interface WeaponModEntry {
  id: string;
  normalizedName: string;
  nameKo: string;
  nameEn: string;
  shortNameKo: string;
  shortNameEn: string;
  iconLink: string;
  inspectImageLink: string;
  image512pxLink: string;
  descriptionKo: string;
  wikiLink: string | null;
  categoryKey: ModCategoryKey;
  primaryCategoryId: string;
  ergonomics: number;
  recoilModifier: number;
  accuracyModifier: number;
  heatFactor: number;
  coolingFactor: number;
  durabilityBurnFactor: number;
  weight: number;
  capacity: number | null;
  zoomLevels: number[] | null;
  slots: ModSlotSpec[];
  conflictingItems: string[];
  conflictingSlotIds: string[];
  isNoFlea: boolean;
  buyFromTrader: TraderBuyOffer[];
  lastLowPrice: number | null;
  avg24hPrice: number | null;
  basePrice: number;
}

export interface MuzzleComboEntry {
  id: string;
  baseMuzzle: WeaponModEntry;
  silencer: WeaponModEntry;
  slotNameId: string;
  combinedRecoilModifier: number;
  combinedErgonomics: number;
  combinedWeight: number;
}

export interface GunEntry {
  id: string;
  normalizedName: string;
  nameKo: string;
  nameEn: string;
  shortNameKo: string;
  shortNameEn: string;
  iconLink: string;
  inspectImageLink: string;
  image512pxLink: string;
  descriptionKo: string;
  wikiLink: string | null;
  gunClass: GunClassKey;
  gunClassLabelKo: string;
  caliber: string;
  caliberLabel: string;
  fireRate: number;
  effectiveDistance: number;
  fireModes: string[];
  baseErgonomics: number;
  baseRecoilVertical: number;
  baseRecoilHorizontal: number;
  weight: number;
  allowedAmmo: string[];
  slots: ModSlotSpec[];
  defaultPresetId: string | null;
  defaultPresetPartIds: string[];
  defaultStats: {
    ergonomics: number;
    recoilVertical: number;
    recoilHorizontal: number;
  };
  isNoFlea: boolean;
  buyFromTrader: TraderBuyOffer[];
  lastLowPrice: number | null;
  avg24hPrice: number | null;
}

export interface ArsenalDataset {
  mode: MarketGameMode;
  fetchedAtMs: number;
  ammos: AmmoEntry[];
  ammosById: Record<string, AmmoEntry>;
  calibers: { id: string; label: string; count: number }[];
  mods: WeaponModEntry[];
  modsById: Record<string, WeaponModEntry>;
  muzzleCombos: MuzzleComboEntry[];
  guns: GunEntry[];
  gunsById: Record<string, GunEntry>;
}

const CALIBER_LABELS: Record<string, string> = {
  Caliber556x45NATO: "5.56x45",
  Caliber545x39: "5.45x39",
  Caliber762x39: "7.62x39",
  Caliber762x51: "7.62x51",
  Caliber762x54R: "7.62x54R",
  Caliber9x19PARA: "9x19",
  Caliber12g: "12G",
  Caliber45ACP: ".45 ACP",
  Caliber57x28: "5.7x28",
  Caliber46x30: "4.6x30",
  Caliber9x39: "9x39",
  Caliber300Blackout: ".300 BLK",
  Caliber68x51: "6.8x51",
  Caliber338LM: ".338 LM",
  Caliber127x55: "12.7x55",
  Caliber9x18PM: "9x18",
  Caliber762x25TT: "7.62x25",
  Caliber9x21: "9x21",
  Caliber20g: "20G",
  Caliber23x75: "23x75",
  Caliber366TKM: ".366 TKM",
  Caliber357Magnum: ".357 Mag",
  Caliber50AE: ".50 AE",
  Caliber127x33: ".50 AE",
  Caliber127x99: ".50 BMG",
  Caliber40x46: "40x46",
  Caliber26x75: "26x75",
  Caliber762x35: ".300 BLK",
  Caliber86x70: ".338 LM",
  Caliber9x33R: ".357 Mag",
};

const POPULAR_CALIBER_ORDER = [
  "Caliber556x45NATO",
  "Caliber545x39",
  "Caliber762x39",
  "Caliber762x51",
  "Caliber762x54R",
  "Caliber9x19PARA",
  "Caliber12g",
  "Caliber45ACP",
  "Caliber57x28",
  "Caliber46x30",
  "Caliber9x39",
  "Caliber300Blackout",
  "Caliber68x51",
  "Caliber338LM",
  "Caliber127x55",
];

export const POPULAR_CALIBER_IDS = new Set(POPULAR_CALIBER_ORDER);

function formatCaliberLabel(raw: string): string {
  if (CALIBER_LABELS[raw]) return CALIBER_LABELS[raw];
  return raw.replace(/^Caliber/, "").replace(/NATO|PARA|PM|TT/g, "").trim() || raw;
}

const MOD_CATEGORY_MAP: Record<string, ModCategoryKey> = {
  "55818af64bdc2d5b648b4570": "foregrip",
  "55818a684bdc2ddd698b456d": "pistol_grip",
  "55818a594bdc2db9688b456a": "stock",
  "550aa4cd4bdc2dd8348b456c": "silencer",
  "550aa4bf4bdc2dd6348b456b": "muzzle",
  "550aa4dd4bdc2dc9348b4569": "muzzle_adapter",
  "55818a104bdc2db9688b4569": "handguard",
  "555ef6e44bdc2de9068b457e": "barrel",
  "5448bc234bdc2d3c308b4569": "magazine",
  "55818a304bdc2db5418b457d": "receiver",
  "55818a6f4bdc2db9688b456b": "charging_handle",
  "56ea9461d2720b67698b456f": "gas_block",
  "55818b224bdc2dde698b456f": "mount",
  "55818ad54bdc2ddc698b4569": "optic",
  "55818ae44bdc2dde698b456c": "optic",
  "55818add4bdc2d5b648b456f": "optic",
  "55818acf4bdc2dde698b456b": "optic",
  "55818aeb4bdc2ddc698b456a": "optic",
  "55818ac54bdc2d5b648b456e": "iron_sight",
  "55818b164bdc2ddc698b456c": "tactical",
  "55818b084bdc2d5b648b4571": "tactical",
};

const GUN_CLASS_MAP: Record<string, { key: GunClassKey; labelKo: string }> = {
  "5447b5f14bdc2d61278b4567": { key: "ar", labelKo: "돌격소총" },
  "5447b5fc4bdc2d87278b4567": { key: "carbine", labelKo: "카빈" },
  "5447b5e04bdc2d62278b4567": { key: "smg", labelKo: "기관단총" },
  "5447b6194bdc2d67278b4567": { key: "dmr", labelKo: "지정사수소총" },
  "5447b6254bdc2dc3278b4568": { key: "sniper", labelKo: "저격소총" },
  "5447b6094bdc2dc3278b4567": { key: "shotgun", labelKo: "산탄총" },
  "5447b5cf4bdc2d65278b4567": { key: "pistol", labelKo: "권총" },
  "6ae86460b0675a875c08632d": { key: "lmg", labelKo: "기관총" },
  "6ae86460b10c4a459f08632c": { key: "lmg", labelKo: "기관총" },
  "6ae8645f4c3cc7e32e086329": { key: "pistol", labelKo: "리볼버" },
  "6ae8645fe91febd4b008632a": { key: "shotgun", labelKo: "산탄총" },
  "5447bedf4bdc2d87278b4568": { key: "special", labelKo: "특수화기" },
  "6ae86460737688abd408632b": { key: "special", labelKo: "유탄발사기" },
  "67446d4f04141c10630604e7": { key: "special", labelKo: "특수화기" },
};

export const GUN_CLASS_FILTERS: { key: GunClassKey | "all"; labelKo: string }[] = [
  { key: "all", labelKo: "전체" },
  { key: "ar", labelKo: "돌격소총" },
  { key: "carbine", labelKo: "카빈" },
  { key: "smg", labelKo: "SMG" },
  { key: "dmr", labelKo: "DMR" },
  { key: "sniper", labelKo: "저격" },
  { key: "shotgun", labelKo: "산탄총" },
  { key: "lmg", labelKo: "기관총" },
  { key: "pistol", labelKo: "권총" },
];

export const MOD_CATEGORY_LABELS: Record<ModCategoryKey, string> = {
  foregrip: "전방손잡이",
  pistol_grip: "권총손잡이",
  stock: "개머리판·섀시",
  silencer: "소음기",
  muzzle: "소염기·보정기",
  muzzle_adapter: "총구 어댑터",
  handguard: "핸드가드",
  barrel: "총열",
  magazine: "탄창",
  receiver: "리시버·커버",
  charging_handle: "장전손잡이",
  gas_block: "가스블록",
  mount: "마운트·레일",
  optic: "조준경·스코프",
  iron_sight: "기계식 가늠자",
  tactical: "전술장비",
  other: "기타",
};

/**
 * Estimate penetration rating (0..6) against EFT armor class (1..6).
 * 6: 즉시 관통 (pen >= C*10 + 5)
 * 5: 매우 높음 (pen >= C*10)
 * 4: 높음     (pen >= C*10 - 4)
 * 3: 보통     (pen >= C*10 - 8)
 * 2: 낮음     (pen >= C*10 - 12)
 * 1: 매우 낮음 (pen >= C*10 - 18)
 * 0: 관통 불가
 */
export function computeArmorPenRating(pen: number, armorClass: number): number {
  const diff = pen - armorClass * 10;
  if (diff >= 5) return 6;
  if (diff >= 0) return 5;
  if (diff >= -4) return 4;
  if (diff >= -8) return 3;
  if (diff >= -12) return 2;
  if (diff >= -18) return 1;
  return 0;
}

function asNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

function normalizeBuyOffers(
  raw: {
    trader?: string;
    price?: number;
    priceRUB?: number;
    currency?: string;
    minTraderLevel?: number;
    taskUnlock?: string | null;
    buyLimit?: number | null;
  }[] | undefined,
): TraderBuyOffer[] {
  return (raw ?? [])
    .filter((b) => Boolean(b.trader) && typeof b.priceRUB === "number" && b.priceRUB > 0)
    .map((b) => ({
      traderId: b.trader!,
      price: typeof b.price === "number" ? b.price : b.priceRUB ?? 0,
      priceRUB: b.priceRUB ?? 0,
      currency: b.currency || "RUB",
      minTraderLevel:
        typeof b.minTraderLevel === "number" && b.minTraderLevel >= 1 ? b.minTraderLevel : 1,
      taskUnlock: typeof b.taskUnlock === "string" && b.taskUnlock ? b.taskUnlock : null,
      buyLimit: typeof b.buyLimit === "number" && b.buyLimit > 0 ? b.buyLimit : null,
    }))
    .sort((a, b) => a.priceRUB - b.priceRUB);
}

function normalizeSlots(rawSlots: unknown): ModSlotSpec[] {
  if (!Array.isArray(rawSlots)) return [];
  const out: ModSlotSpec[] = [];
  for (const raw of rawSlots as RawModSlot[]) {
    if (!raw || typeof raw !== "object") continue;
    const allowed = Array.isArray(raw.filters?.allowedItems)
      ? raw.filters!.allowedItems!.filter((x): x is string => typeof x === "string" && Boolean(x))
      : [];
    if (allowed.length === 0) continue;
    out.push({
      id: typeof raw.id === "string" ? raw.id : raw.nameId ?? "",
      name: typeof raw.name === "string" ? raw.name : raw.nameId ?? "SLOT",
      nameId: typeof raw.nameId === "string" ? raw.nameId : raw.id ?? "slot",
      required: Boolean(raw.required),
      allowedItems: allowed,
    });
  }
  return out;
}

function buildArsenalFromBundle(bundle: RawMarketBundle): ArsenalDataset {
  const { rawItems, ko, en, mode, fetchedAtMs } = bundle;
  const ammos: AmmoEntry[] = [];
  const ammosById: Record<string, AmmoEntry> = {};
  const mods: WeaponModEntry[] = [];
  const modsById: Record<string, WeaponModEntry> = {};
  const guns: GunEntry[] = [];
  const gunsById: Record<string, GunEntry> = {};
  const caliberCounts = new Map<string, number>();

  for (const [id, raw] of Object.entries(rawItems)) {
    const types = Array.isArray(raw.types) ? raw.types : [];
    const props = raw.properties ?? {};
    const nameKey = raw.name ?? `${id} Name`;
    const shortKey = raw.shortName ?? `${id} ShortName`;
    const nameKo = ko[nameKey] || en[nameKey] || raw.normalizedName || id;
    const nameEn = en[nameKey] || raw.normalizedName || id;
    const shortNameKo = ko[shortKey] || en[shortKey] || nameKo;
    const shortNameEn = en[shortKey] || nameEn;
    const iconLink =
      raw.iconLink || raw.gridImageLink || `https://assets.tarkov.dev/${id}-icon.webp`;
    const inspectImageLink =
      raw.inspectImageLink || `https://assets.tarkov.dev/${id}-image.webp`;
    const image512pxLink =
      raw.image512pxLink || `https://assets.tarkov.dev/${id}-512.webp`;
    const descriptionKo =
      typeof raw.description === "string" ? ko[raw.description] || en[raw.description] || "" : "";
    const isNoFlea = types.includes("noFlea");
    const lastLowPrice =
      typeof raw.lastLowPrice === "number" && raw.lastLowPrice > 0 ? raw.lastLowPrice : null;
    const avg24hPrice =
      typeof raw.avg24hPrice === "number" && raw.avg24hPrice > 0 ? raw.avg24hPrice : null;
    const buyFromTrader = normalizeBuyOffers(raw.buyFromTrader);

    // 1. Ammo
    if (
      types.includes("ammo") &&
      typeof props.penetrationPower === "number" &&
      Number.isFinite(props.penetrationPower)
    ) {
      const caliber = typeof props.caliber === "string" ? props.caliber : "Unknown";
      const caliberLabel = formatCaliberLabel(caliber);
      const damage = asNum(props.damage);
      const projectileCount = Math.max(1, Math.round(asNum(props.projectileCount, 1)));
      const pen = asNum(props.penetrationPower);
      const entry: AmmoEntry = {
        id,
        normalizedName: raw.normalizedName || id,
        nameKo,
        nameEn,
        shortNameKo,
        shortNameEn,
        iconLink,
        inspectImageLink,
        image512pxLink,
        descriptionKo,
        wikiLink: raw.wikiLink ?? null,
        caliber,
        caliberLabel,
        damage,
        projectileCount,
        totalDamage: damage * projectileCount,
        penetrationPower: pen,
        armorDamage: asNum(props.armorDamage),
        fragmentationChance: asNum(props.fragmentationChance),
        ricochetChance: asNum(props.ricochetChance),
        initialSpeed: asNum(props.initialSpeed),
        recoilModifier: asNum(props.recoilModifier),
        accuracyModifier: asNum(props.accuracyModifier),
        heavyBleedModifier: asNum(props.heavyBleedModifier),
        lightBleedModifier: asNum(props.lightBleedModifier),
        durabilityBurnFactor: asNum(props.durabilityBurnFactor, 1),
        heatFactor: asNum(props.heatFactor, 1),
        weight: asNum(raw.weight),
        tracer: Boolean(props.tracer),
        tracerColor: typeof props.tracerColor === "string" ? props.tracerColor : null,
        isNoFlea,
        buyFromTrader,
        lastLowPrice,
        avg24hPrice,
        armorRatings: [
          computeArmorPenRating(pen, 1),
          computeArmorPenRating(pen, 2),
          computeArmorPenRating(pen, 3),
          computeArmorPenRating(pen, 4),
          computeArmorPenRating(pen, 5),
          computeArmorPenRating(pen, 6),
        ],
      };
      ammos.push(entry);
      ammosById[id] = entry;
      caliberCounts.set(caliber, (caliberCounts.get(caliber) ?? 0) + 1);
    }

    // 2. Weapon Mods
    if (types.includes("mods") && !types.includes("preset")) {
      const primaryCategoryId = raw.categories?.[0] ?? "none";
      const categoryKey = MOD_CATEGORY_MAP[primaryCategoryId] ?? "other";
      const zoomRaw = props.zoomLevels;
      const zoomLevels = Array.isArray(zoomRaw)
        ? zoomRaw
            .flatMap((z) => (Array.isArray(z) ? z : [z]))
            .filter((n): n is number => typeof n === "number" && Number.isFinite(n))
        : null;
      const entry: WeaponModEntry = {
        id,
        normalizedName: raw.normalizedName || id,
        nameKo,
        nameEn,
        shortNameKo,
        shortNameEn,
        iconLink,
        inspectImageLink,
        image512pxLink,
        descriptionKo,
        wikiLink: raw.wikiLink ?? null,
        categoryKey,
        primaryCategoryId,
        ergonomics: asNum(props.ergonomics),
        recoilModifier: asNum(props.recoilModifier),
        accuracyModifier: asNum(props.accuracyModifier),
        heatFactor: asNum(props.heatFactor, 1),
        coolingFactor: asNum(props.coolingFactor, 1),
        durabilityBurnFactor: asNum(props.durabilityBurnFactor, 1),
        weight: asNum(raw.weight),
        capacity: typeof props.capacity === "number" ? props.capacity : null,
        zoomLevels: zoomLevels && zoomLevels.length > 0 ? zoomLevels : null,
        slots: normalizeSlots(props.slots),
        conflictingItems: Array.isArray(raw.conflictingItems)
          ? raw.conflictingItems.filter((x): x is string => typeof x === "string")
          : [],
        conflictingSlotIds: Array.isArray(raw.conflictingSlotIds)
          ? raw.conflictingSlotIds.filter((x): x is string => typeof x === "string")
          : [],
        isNoFlea,
        buyFromTrader,
        lastLowPrice,
        avg24hPrice,
        basePrice: asNum(raw.basePrice),
      };
      mods.push(entry);
      modsById[id] = entry;
    }

    // 3. Base Guns (exclude presets)
    if (types.includes("gun") && !types.includes("preset")) {
      const primaryCategoryId = raw.categories?.[0] ?? "none";
      const cls = GUN_CLASS_MAP[primaryCategoryId] ?? { key: "special" as GunClassKey, labelKo: "특수화기" };
      const caliber = typeof props.caliber === "string" ? props.caliber : "Unknown";
      const defaultPresetId =
        typeof props.defaultPreset === "string" ? props.defaultPreset : null;
      const defaultPresetRaw = defaultPresetId ? rawItems[defaultPresetId] : undefined;
      const baseErgonomics = asNum(props.ergonomics);
      const baseRecoilVertical = asNum(props.recoilVertical);
      const baseRecoilHorizontal = asNum(props.recoilHorizontal);
      const presetProps = defaultPresetRaw?.properties ?? {};
      const defaultPresetPartIds = (defaultPresetRaw?.containsItems ?? [])
        .map((c) => c.item)
        // Exclude gun receiver body itself so ergonomics is never double-counted
        .filter((itemId) => itemId && itemId !== id);

      const defaultStats = defaultPresetRaw
        ? {
            ergonomics: asNum(presetProps.ergonomics, baseErgonomics),
            recoilVertical: asNum(presetProps.recoilVertical, baseRecoilVertical),
            recoilHorizontal: asNum(presetProps.recoilHorizontal, baseRecoilHorizontal),
          }
        : {
            ergonomics: baseErgonomics,
            recoilVertical: baseRecoilVertical,
            recoilHorizontal: baseRecoilHorizontal,
          };

      const entry: GunEntry = {
        id,
        normalizedName: raw.normalizedName || id,
        nameKo,
        nameEn,
        shortNameKo,
        shortNameEn,
        iconLink,
        inspectImageLink,
        image512pxLink,
        descriptionKo,
        wikiLink: raw.wikiLink ?? null,
        gunClass: cls.key,
        gunClassLabelKo: cls.labelKo,
        caliber,
        caliberLabel: formatCaliberLabel(caliber),
        fireRate: asNum(props.fireRate),
        effectiveDistance: asNum(props.effectiveDistance),
        fireModes: Array.isArray(props.fireModes)
          ? props.fireModes.filter((x): x is string => typeof x === "string")
          : [],
        baseErgonomics,
        baseRecoilVertical,
        baseRecoilHorizontal,
        weight: asNum(raw.weight),
        allowedAmmo: Array.isArray(props.allowedAmmo)
          ? props.allowedAmmo.filter((x): x is string => typeof x === "string")
          : [],
        slots: normalizeSlots(props.slots),
        defaultPresetId,
        defaultPresetPartIds,
        defaultStats,
        isNoFlea,
        buyFromTrader,
        lastLowPrice,
        avg24hPrice,
      };
      guns.push(entry);
      gunsById[id] = entry;
    }
  }

  // 4. Build 2-stage Muzzle + Silencer combos
  const muzzleCombos: MuzzleComboEntry[] = [];
  const seenCombo = new Set<string>();
  for (const base of mods) {
    if (base.categoryKey !== "muzzle" && base.categoryKey !== "muzzle_adapter") continue;
    for (const slot of base.slots) {
      for (const allowedId of slot.allowedItems) {
        const sil = modsById[allowedId];
        if (!sil || sil.categoryKey !== "silencer") continue;
        const key = `${base.id}+${sil.id}`;
        if (seenCombo.has(key)) continue;
        seenCombo.add(key);
        muzzleCombos.push({
          id: key,
          baseMuzzle: base,
          silencer: sil,
          slotNameId: slot.nameId,
          combinedRecoilModifier:
            Math.round((base.recoilModifier + sil.recoilModifier) * 10000) / 10000,
          combinedErgonomics: Math.round((base.ergonomics + sil.ergonomics) * 10) / 10,
          combinedWeight: Math.round((base.weight + sil.weight) * 1000) / 1000,
        });
      }
    }
  }

  const calibers = Array.from(caliberCounts.entries())
    .map(([id, count]) => ({ id, label: formatCaliberLabel(id), count }))
    .sort((a, b) => {
      const ia = POPULAR_CALIBER_ORDER.indexOf(a.id);
      const ib = POPULAR_CALIBER_ORDER.indexOf(b.id);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

  guns.sort((a, b) => {
    const classOrder: Record<GunClassKey, number> = {
      ar: 0,
      carbine: 1,
      smg: 2,
      dmr: 3,
      sniper: 4,
      lmg: 5,
      shotgun: 6,
      pistol: 7,
      special: 8,
    };
    return (
      (classOrder[a.gunClass] ?? 9) - (classOrder[b.gunClass] ?? 9) ||
      a.nameKo.localeCompare(b.nameKo, "ko")
    );
  });

  return {
    mode,
    fetchedAtMs,
    ammos,
    ammosById,
    calibers,
    mods,
    modsById,
    muzzleCombos,
    guns,
    gunsById,
  };
}

const arsenalCache: Record<MarketGameMode, ArsenalDataset | null> = {
  regular: null,
  pve: null,
};

export function getCachedArsenalDataset(mode: MarketGameMode): ArsenalDataset | null {
  return arsenalCache[mode];
}

export async function fetchArsenalDataset(
  mode: MarketGameMode,
  options?: { force?: boolean },
): Promise<ArsenalDataset> {
  const existing = arsenalCache[mode];
  if (!options?.force && existing && Date.now() - existing.fetchedAtMs < 60_000) {
    return existing;
  }
  const bundle = await fetchRawMarketBundle(mode, options);
  const built = buildArsenalFromBundle(bundle);
  arsenalCache[mode] = built;
  return built;
}

export function getPartBuyPrice(
  item: {
    isNoFlea: boolean;
    buyFromTrader: TraderBuyOffer[];
    lastLowPrice: number | null;
    avg24hPrice: number | null;
  },
  opts: {
    maxTraderLevel: number;
    includeFlea: boolean;
    basis: "lastLow" | "avg24h";
  },
): { priceRUB: number; source: "trader" | "flea" | "none"; traderId?: string; traderLevel?: number } {
  let bestTrader: { priceRUB: number; source: "trader"; traderId: string; traderLevel: number } | null = null;
  for (const offer of item.buyFromTrader) {
    if (offer.minTraderLevel > opts.maxTraderLevel || offer.priceRUB <= 0) continue;
    if (!bestTrader || offer.priceRUB < bestTrader.priceRUB) {
      bestTrader = {
        priceRUB: offer.priceRUB,
        source: "trader",
        traderId: offer.traderId,
        traderLevel: offer.minTraderLevel,
      };
    }
  }

  let bestFlea: { priceRUB: number; source: "flea" } | null = null;
  if (opts.includeFlea && !item.isNoFlea) {
    const p =
      opts.basis === "avg24h"
        ? item.avg24hPrice || item.lastLowPrice || 0
        : item.lastLowPrice || item.avg24hPrice || 0;
    if (p > 0) {
      bestFlea = { priceRUB: p, source: "flea" };
    }
  }

  if (bestTrader && bestFlea) {
    return bestTrader.priceRUB <= bestFlea.priceRUB ? bestTrader : bestFlea;
  }
  return bestTrader ?? bestFlea ?? { priceRUB: 0, source: "none" };
}

export function getCompatibleModIdsForGun(
  gunId: string,
  arsenal: ArsenalDataset,
): Set<string> {
  const gun = arsenal.gunsById[gunId];
  const result = new Set<string>();
  if (!gun) return result;

  const queue: { id: string; depth: number; isRoot: boolean }[] = [
    { id: gun.id, depth: 0, isRoot: true },
  ];
  const visitedDepth = new Map<string, number>();

  while (queue.length > 0) {
    const cur = queue.shift()!;
    if (cur.depth >= 6) continue;
    const slots = cur.isRoot ? gun.slots : arsenal.modsById[cur.id]?.slots ?? [];
    for (const s of slots) {
      for (const aid of s.allowedItems) {
        if (!arsenal.modsById[aid]) continue;
        result.add(aid);
        const prevD = visitedDepth.get(aid);
        if (prevD === undefined || cur.depth + 1 < prevD) {
          visitedDepth.set(aid, cur.depth + 1);
          queue.push({ id: aid, depth: cur.depth + 1, isRoot: false });
        }
      }
    }
  }
  return result;
}
