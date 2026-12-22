export interface WorldPos {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedPoint {
  tilePxZ0: [number, number];
  normX: number;
  normY: number;
  boundsNormX?: number;
  boundsNormY?: number;
  inBounds?: boolean;
  svgX?: number;
  svgY?: number;
}

export interface OutlineVertex {
  world: WorldPos;
  projected: ProjectedPoint | null;
}

export interface RasterLayerMeta {
  file: string;
  layerName: string;
  tilePath: string;
  zoom: number;
  tileSize: number;
  widthPx: number;
  heightPx: number;
  z0MinX: number;
  z0MaxX: number;
  z0MinY: number;
  z0MaxY: number;
  isOverlay?: boolean;
}

export interface MapLabel {
  position: [number, number];
  text: string;
  top?: number | null;
  bottom?: number | null;
  rotation?: number;
  size?: number;
}

export interface BoundsBoxZ0 {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

export interface MapLayerExtent {
  height: [number, number];
  bounds?: [number, number][][];
}

export interface MapCalibration {
  projection: string;
  minZoom: number;
  maxZoom: number;
  tileSize: number;
  transform: [number, number, number, number];
  coordinateRotation: number;
  bounds: [[number, number], [number, number]];
  svgBounds?: [[number, number], [number, number]] | null;
  boundsBoxZ0: BoundsBoxZ0;
  svgBoundsBoxZ0?: BoundsBoxZ0 | null;
  localSvgPath?: string;
  svgLayer?: string | null;
  svgViewBox?: { x: number; y: number; width: number; height: number } | null;
  svgGroups?: string[];
  svgGroupMeta?: { id: string; keepWithGroup: string | null; elementCount: number }[];
  tilePath?: string | null;
  rasterLayers: RasterLayerMeta[];
  heightRange?: [number, number] | null;
  layers: {
    name: string;
    svgLayer?: string | null;
    tilePath?: string | null;
    show?: boolean;
    extents?: MapLayerExtent[];
  }[];
  labels: MapLabel[];
}

export interface MapConfigEntry {
  id: string;
  normalizedName: string;
  canonicalMapKey: string;
  isVariant: boolean;
  nameEn: string;
  nameKo: string;
  descriptionEn: string;
  descriptionKo: string;
  wiki?: string;
  raidDuration?: number;
  players?: string;
  calibration: MapCalibration | null;
}

export interface ExtractPoi {
  id: string;
  rawName: string;
  nameEn: string;
  nameKo: string;
  faction: "pmc" | "scav" | "shared" | string;
  world: WorldPos;
  top?: number | null;
  bottom?: number | null;
  floor: string[];
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
  switches?: string[];
}

export interface TransitPoi {
  id?: string;
  rawDescription?: string;
  descriptionEn: string;
  descriptionKo: string;
  destinationMapId: string;
  world: WorldPos;
  top?: number | null;
  bottom?: number | null;
  floor: string[];
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
}

export interface LockPoi {
  keyId: string;
  keyNameEn: string;
  keyNameKo: string;
  keyShortNameEn: string;
  keyShortNameKo: string;
  keyIconLink?: string;
  lockType?: string;
  needsPower: boolean;
  world: WorldPos;
  top?: number | null;
  bottom?: number | null;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface HazardPoi {
  hazardType: string;
  nameEn: string;
  nameKo: string;
  world: WorldPos;
  top?: number | null;
  bottom?: number | null;
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
}

export interface PmcSpawnPoi {
  id: string;
  labelKo: string;
  labelEn: string;
  nearbyLabel?: string | null;
  pointCount: number;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface ScavSpawnPoi {
  id: string;
  zoneName: string;
  nameKo: string;
  nameEn: string;
  nearbyLabel?: string | null;
  pointCount: number;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
}

export interface SniperScavSpawnPoi {
  id: string;
  zoneName: string;
  labelKo: string;
  labelEn: string;
  pointCount: number;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface BossSpawnEscort {
  mobId: string;
  nameKo: string;
  nameEn: string;
  minCount: number;
  maxCount: number;
}

export interface BossSpawnMember {
  mobId: string;
  normalizedName: string;
  nameKo: string;
  nameEn: string;
  category: "boss" | "cultist" | "raider" | "rogue" | "faction" | string;
  portraitLink?: string | null;
  spawnChanceRegular: number | null;
  spawnChancePve: number | null;
  locationChance: number;
  escorts: BossSpawnEscort[];
}

export interface BossSpawnPoi {
  id: string;
  spawnKey: string;
  locationNameKo: string;
  locationNameEn: string;
  pointCount: number;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
  bosses: BossSpawnMember[];
}

export interface BtrStopPoi {
  id: string;
  rawKey: string;
  stopNumber: number;
  nameEn: string;
  nameKo: string;
  btrOnlyAccess?: boolean;
  noteKo?: string | null;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface SwitchPoi {
  id: string;
  nameEn: string;
  nameKo: string;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface MapPoiEntry {
  id: string;
  normalizedName: string;
  canonicalMapKey: string;
  nameEn: string;
  nameKo: string;
  extracts: ExtractPoi[];
  transits: TransitPoi[];
  locks: LockPoi[];
  switches?: SwitchPoi[];
  hazards: HazardPoi[];
  pmcSpawns?: PmcSpawnPoi[];
  scavSpawns?: ScavSpawnPoi[];
  sniperScavSpawns?: SniperScavSpawnPoi[];
  bossSpawns?: BossSpawnPoi[];
  roamingBosses?: BossSpawnMember[];
  btrStops?: BtrStopPoi[];
}

export interface FloorLayerSpec {
  id: string;
  nameEn: string;
  nameKo: string;
  isBase: boolean;
  svgShowGroups: string[];
  svgDimBase: boolean;
  rasterFile: string | null;
  rasterIsOverlay: boolean;
  tilePath: string | null;
  questMarkerCount: number;
  labelCount: number;
  lockedRoomCount: number;
}

export interface BuildingSpec {
  id: string;
  nameEn: string;
  nameKo: string;
  descriptionKo: string;
  floors: string[];
  worldBounds: [[number, number], [number, number]];
  projectedBounds: {
    normBox: [number, number, number, number];
    tilePxZ0Box: [number, number, number, number];
    svgBox?: [number, number, number, number];
  } | null;
  linkedReferenceMapIds: string[];
  labelCount: number;
  lockedRoomCount: number;
}

export interface InteriorReferenceMap {
  id: string;
  mapKey: string;
  filename: string;
  titleEn: string;
  titleKo: string;
  coversBuildings: string[];
  author: string;
  authorLink: string;
  license: string;
  highlightsKo: string;
  file: string;
  widthPx: number;
  heightPx: number;
}

export interface MapInteriorSpec {
  id: string;
  nameEn: string;
  nameKo: string;
  hasSvgFloors: boolean;
  hasRasterFloors: boolean;
  floorCount: number;
  floorLayers: FloorLayerSpec[];
  buildingCount: number;
  buildings: BuildingSpec[];
  referenceMaps: InteriorReferenceMap[];
  totalLabels: number;
  totalLockedRooms: number;
}

export interface TaskCoordinate {
  kind: "zone" | "questItemSpawn" | "extract" | "transit";
  zoneId?: string;
  spawnIndex?: number;
  labelEn?: string;
  labelKo?: string;
  canonicalMapKey: string;
  world: WorldPos;
  top?: number | null;
  bottom?: number | null;
  floor: string[];
  projected: ProjectedPoint | null;
  outline: OutlineVertex[];
}

export interface ItemBrief {
  id: string;
  normalizedName?: string;
  nameEn: string;
  nameKo: string;
  shortNameEn?: string;
  shortNameKo?: string;
  iconLink?: string;
  baseImageLink?: string;
  wikiLink?: string;
}

export interface TaskObjective {
  id: string;
  type: string;
  descriptionEn: string;
  descriptionKo: string;
  optional: boolean;
  maps: {
    id: string;
    canonicalMapKey: string;
    nameEn: string;
    nameKo: string;
  }[];
  questItem: ItemBrief | null;
  markerItem: ItemBrief | null;
  itemIds: string[];
  requiredKeys: ItemBrief[][];
  conditions: Record<string, unknown>;
  coordinates: TaskCoordinate[];
}

export interface LockLocationRef {
  lockType?: string;
  needsPower: boolean;
  world: WorldPos;
  floor: string[];
  projected: ProjectedPoint | null;
}

export interface NeededKeyEntry {
  mapId: string;
  mapNormalizedName: string | null;
  canonicalMapKey: string | null;
  keys: (ItemBrief & {
    lockLocations: LockLocationRef[];
  })[];
}

export interface TarkovTask {
  id: string;
  normalizedName: string;
  nameEn: string;
  nameKo: string;
  traderId: string;
  traderNameEn: string;
  traderNameKo: string;
  primaryMap: {
    id: string;
    canonicalMapKey: string;
    nameEn: string | null;
    nameKo: string | null;
  } | null;
  maps: string[];
  mapsWithCoordinates: string[];
  hasExactCoordinates: boolean;
  coordinateCount: number;
  minPlayerLevel: number;
  kappaRequired: boolean;
  lightkeeperRequired: boolean;
  factionName: string;
  wikiLink?: string;
  taskImageLink?: string;
  availability: {
    regular: boolean;
    pvpSeason: boolean;
    pve: boolean;
  };
  prerequisites: {
    taskId: string;
    nameEn: string;
    nameKo: string;
    status: string[];
  }[];
  unlocks: {
    taskId: string;
    nameEn: string;
    nameKo: string;
    status: string[];
  }[];
  traderRequirements: {
    traderId: string;
    traderNameEn: string;
    traderNameKo: string;
    requirementType: string;
    compareMethod: string;
    value: number;
  }[];
  otherRequirements?: {
    id?: string;
    type: string;
    traders?: {
      traderId: string;
      traderNameEn?: string;
      traderNameKo?: string;
    }[];
    variableId?: string;
    compareMethod?: string;
    value?: number;
  }[];
  neededKeys: NeededKeyEntry[];
  objectives: TaskObjective[];
  rewards?: {
    experience?: number;
    traderStanding?: {
      traderId: string;
      traderNameEn?: string;
      traderNameKo?: string;
      standing: number;
    }[];
    items?: {
      item: ItemBrief;
      count: number;
    }[];
  };
}

export interface TraderInfo {
  id: string;
  normalizedName: string;
  nameEn: string;
  nameKo: string;
  imageLink?: string;
}

export interface OverlaySettings {
  quests: boolean;
  pmcExtracts: boolean;
  scavExtracts: boolean;
  transits: boolean;
  btrStops: boolean;
  switches: boolean;
  locks: boolean;
  labels: boolean;
  hazards: boolean;
  pinLabels: boolean;
  pmcSpawns: boolean;
  scavSpawns: boolean;
  sniperScavSpawns: boolean;
  bossSpawns: boolean;
}

export interface LocationTrackerSettings {
  enabled: boolean;
  screenshotDir: string;
  autoSwitchFloor: boolean;
  autoCenter: boolean;
  showTrail: boolean;
}

export interface PlayerLocation {
  filename: string;
  timestamp?: string | null;
  x: number;
  y: number;
  z: number;
  qx?: number | null;
  qy?: number | null;
  qz?: number | null;
  qw?: number | null;
  worldYawDeg?: number | null;
  detectedAtMs: number;
}

export interface WatcherStatus {
  watching: boolean;
  path: string;
  resolvedPath: string;
  screenshotCount: number;
  lastError?: string | null;
  latestLocation?: PlayerLocation | null;
}

export interface HideoutItemRequirement {
  itemId: string;
  count: number;
  foundInRaid: boolean;
}

export interface HideoutLevelSpec {
  id: string;
  level: number;
  constructionTime: number;
  descriptionEn: string;
  descriptionKo: string;
  itemRequirements: HideoutItemRequirement[];
  stationLevelRequirements: {
    stationId: string;
    level: number;
  }[];
  traderRequirements: {
    traderId: string;
    traderNameKo: string;
    level: number;
  }[];
}

export interface HideoutStationSpec {
  id: string;
  normalizedName: string;
  areaType?: number | null;
  nameEn: string;
  nameKo: string;
  maxLevel: number;
  imageLink?: string;
  localIconPath?: string;
  levels: HideoutLevelSpec[];
}

export interface NeededItemMeta {
  id: string;
  normalizedName: string;
  nameEn: string;
  nameKo: string;
  shortNameEn: string;
  shortNameKo: string;
  iconLink: string;
  localIconPath: string;
  wikiLink?: string | null;
  isCurrency: boolean;
}

export type QuestLogModeFilter = "all" | "pve" | "pvp";

export interface QuestLogSyncSettings {
  enabled: boolean;
  logsDir: string;
  autoAddStarted: boolean;
  autoCompleteFinished: boolean;
  autoCompletePrereqs: boolean;
  gameModeFilter: QuestLogModeFilter;
  autoSwitchMap: boolean;
  expiryAlertsEnabled: boolean;
  autoSwitchProfileByLog: boolean;
  raidTimerEnabled: boolean;
  liveTradeAlertsEnabled: boolean;
  audioAlertsEnabled: boolean;
  audioVolume: number;
}

export interface RaidMapDetectedEvent {
  mapKey: string;
  rawLocation: string;
  raidMode: "Local" | "Online" | string;
  gameMode: string;
  isTransit: boolean;
  logTimestamp: string;
  sourceFile: string;
}

export interface FleaOfferSoldEvent {
  id: string;
  offerId: string;
  handbookId: string;
  count: number;
  logTimestamp: string;
  gameMode: string;
  sourceFile: string;
}

export interface RaidLifecycleEvent {
  phase: "matching" | "loading" | "matched" | "deployed" | "ended" | "cancelled" | string;
  mapKey?: string | null;
  rawLocation?: string | null;
  raidMode?: string | null;
  gameMode: string;
  isTransit: boolean;
  timeVariant?: string | null;
  logTimestamp: string;
  sourceFile: string;
}

export interface SessionModeDetectedEvent {
  gameMode: MarketGameMode | string;
  logTimestamp: string;
  sourceFile: string;
}

export interface ModeProfileState {
  activeQuestIds: string[];
  completedQuestIds: string[];
  completedObjectiveIds: string[];
  hideoutLevels: Record<string, number>;
  dismissedMailIds: string[];
  usedCultistRecipeIds: string[];
}

export interface ModeProfiles {
  regular: ModeProfileState;
  pve: ModeProfileState;
}

export interface HideoutTimerEntry {
  id: string;
  kind: "craft" | "cultist" | "scav_case" | "custom" | string;
  label: string;
  stationNameKo?: string | null;
  iconLink?: string | null;
  startedAtMs: number;
  endsAtMs: number;
  gameMode: MarketGameMode | string;
  notified: boolean;
}

export interface RaidHistoryEntry {
  id: string;
  mapKey: string;
  rawLocation: string;
  gameMode: "pve" | "pvp" | "unknown" | string;
  raidMode: "Local" | "Online" | string;
  isGroup: boolean;
  startedAt: string;
  endedAt?: string | null;
  durationSec?: number | null;
  loadingSec?: number | null;
  serverHost?: string | null;
  serverRegion?: string | null;
  shortId?: string | null;
  rttMs?: number | null;
  packetLoss?: number | null;
  transitChain: string[];
  sessionFolder: string;
}

export type MailExpiryCategory =
  | "insurance"
  | "flea_sale"
  | "flea_return"
  | "quest_reward"
  | "btr_delivery"
  | "system";

export interface MailExpiryAttachment {
  tpl: string;
  count: number;
  foundInRaid: boolean;
  durability?: number | null;
  maxDurability?: number | null;
  slotId?: string | null;
  parentId?: string | null;
  itemId?: string | null;
}

export interface MailExpiryItem {
  id: string;
  messageType: number;
  category: MailExpiryCategory;
  traderId: string;
  dt: number;
  maxStorageTime: number;
  expiresAtMs: number;
  logTimestamp: string;
  gameMode: string;
  sourceFile: string;
  taskId?: string | null;
  buyerNickname?: string | null;
  soldItemTpl?: string | null;
  soldItemCount?: number | null;
  locationRaw?: string | null;
  items: MailExpiryAttachment[];
}

export interface FleaRatingEvent {
  id: string;
  rating: number;
  isRatingGrowing: boolean;
  logTimestamp: string;
  gameMode: string;
  sourceFile: string;
}

export interface EftLogInsightsResult {
  resolvedPath: string;
  sessionsScanned: number;
  raids: RaidHistoryEntry[];
  mails: MailExpiryItem[];
  fleaRatings: FleaRatingEvent[];
  detectedModes: string[];
  latestRaidAt?: string | null;
}

export type QuestLogEventKind = "started" | "completed" | "failed";

export interface QuestLogEvent {
  taskId: string;
  kind: QuestLogEventKind;
  dt: number;
  logTimestamp: string;
  gameMode: "pvp" | "pve" | "unknown" | string;
  sourceFile: string;
  templateId: string;
}

export interface QuestLogScanResult {
  resolvedPath: string;
  sessionsScanned: number;
  filesScanned: number;
  totalEvents: number;
  startedTaskIds: string[];
  completedTaskIds: string[];
  failedTaskIds: string[];
  events: QuestLogEvent[];
  detectedModes: string[];
  latestEventAt?: string | null;
}

export interface QuestLogWatcherStatus {
  watching: boolean;
  path: string;
  resolvedPath: string;
  filesTracked: number;
  lastError?: string | null;
  latestEvent?: QuestLogEvent | null;
}

export type MarketGameMode = "regular" | "pve";

export interface TraderSellOffer {
  traderId: string;
  price: number;
  priceRUB: number;
  currency: string;
}

export interface TraderBuyOffer {
  traderId: string;
  price: number;
  priceRUB: number;
  currency: string;
  minTraderLevel: number;
  taskUnlock?: string | null;
  buyLimit?: number | null;
}

export interface FleaMarketItem {
  id: string;
  normalizedName: string;
  nameKo: string;
  nameEn: string;
  shortNameKo: string;
  shortNameEn: string;
  iconLink: string;
  wikiLink?: string | null;
  width: number;
  height: number;
  slots: number;
  weight?: number;
  descriptionKo?: string;
  baseImageLink?: string;
  inspectImageLink?: string;
  image512pxLink?: string;
  types: string[];
  isNoFlea: boolean;
  basePrice: number;
  lastLowPrice: number | null;
  avg24hPrice: number | null;
  low24hPrice: number | null;
  high24hPrice: number | null;
  changeLast48hPercent: number | null;
  lastOfferCount: number | null;
  minLevelForFlea: number | null;
  updated?: string | null;
  lastScan?: string | null;
  sellToTrader: TraderSellOffer[];
  bestTraderOffer: TraderSellOffer | null;
  buyFromTrader: TraderBuyOffer[];
  bestTraderBuyOffer: TraderBuyOffer | null;
}

export interface FleaMarketSnapshot {
  mode: MarketGameMode;
  items: FleaMarketItem[];
  itemsById: Record<string, FleaMarketItem>;
  fetchedAtMs: number;
  serverLastModified: string | null;
  latestItemScanIso: string | null;
  sellOfferFeeRate: number;
  sellRequirementFeeRate: number;
  totalItems: number;
  fleaPricedCount: number;
}

export interface UserState {
  activeQuestIds: string[];
  completedQuestIds: string[];
  completedObjectiveIds: string[];
  gameMode: string;
  overlays: OverlaySettings;
  locationTracker: LocationTrackerSettings;
  hideoutLevels: Record<string, number>;
  questLogSync: QuestLogSyncSettings;
  dismissedMailIds: string[];
  usedCultistRecipeIds: string[];
  profiles: ModeProfiles;
  hideoutTimers: HideoutTimerEntry[];
}

export interface TarkovDataset {
  mapsConfig: Record<string, MapConfigEntry>;
  canonicalMaps: MapConfigEntry[];
  mapsPoi: Record<string, MapPoiEntry>;
  interiors: Record<string, MapInteriorSpec>;
  tasks: TarkovTask[];
  tasksById: Record<string, TarkovTask>;
  traders: TraderInfo[];
  tradersById: Record<string, TraderInfo>;
  hideoutStations: HideoutStationSpec[];
  hideoutById: Record<string, HideoutStationSpec>;
  neededItemsById: Record<string, NeededItemMeta>;
  itemsLookupById: Record<string, ItemBrief>;
}
