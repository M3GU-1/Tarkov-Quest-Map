import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  BusFront,
  Check,
  Crosshair,
  ExternalLink,
  KeyRound,
  Layers,
  LogOut,
  Maximize2,
  Navigation,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Ruler,
  Skull,
  SlidersHorizontal,
  Tag,
  User,
  Users,
  X,
  Zap,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  BossSpawnMember,
  BossSpawnPoi,
  BtrStopPoi,
  ExtractPoi,
  FloorLayerSpec,
  LocationTrackerSettings,
  LockLocationRef,
  LockPoi,
  MapConfigEntry,
  MapInteriorSpec,
  MapPoiEntry,
  OverlaySettings,
  PlayerLocation,
  PmcSpawnPoi,
  RasterLayerMeta,
  ScavSpawnPoi,
  SniperScavSpawnPoi,
  SwitchPoi,
  TarkovTask,
  TaskCoordinate,
  TaskObjective,
  TransitPoi,
} from "../types/tarkov";
import { extractSvgInner, loadSvgText } from "../lib/dataLoader";
import {
  canvasToWorldXZ,
  computeMapBearingDeg,
  computeMapHeadingDeg,
  computeWorldDistance2D,
  formatDistanceMeters,
  getBuildingCanvasBox,
  getCompassLabel,
  getShortFloorBadge,
  isWorldPointInMapBounds,
  projectPointToCanvas,
  projectWorldXZToCanvas,
  resolveLabelFloor,
  resolveWorldFloor,
  type RenderMode,
} from "../lib/coords";
import { getQuestColor } from "../lib/colors";
import type { FocusRequest } from "./MapSidebar";

interface MapViewerProps {
  mapConfig: MapConfigEntry;
  mapPoi: MapPoiEntry | undefined;
  interiorSpec: MapInteriorSpec | undefined;
  mapActiveTasks: TarkovTask[];
  completedObjectiveSet: Set<string>;
  hiddenTaskIds: Set<string>;
  overlays: OverlaySettings;
  gameMode?: string;
  onUpdateOverlays: (next: OverlaySettings) => void;
  onToggleObjective: (objectiveId: string) => void;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  focusRequest: FocusRequest | null;
  onSelectFocusedTask: (taskId: string | null) => void;
  onOpenCutawayModal: (refId?: string) => void;
  playerLocation: PlayerLocation | null;
  playerTrail: PlayerLocation[];
  playerLocationNonce: number;
  locationTracker: LocationTrackerSettings;
  onClearPlayerLocation: () => void;
  onOpenSettings: () => void;
}

type SelectedDetail =
  | {
      kind: "quest";
      markerId: string;
      task: TarkovTask;
      objective: TaskObjective;
      coord: TaskCoordinate;
      color: string;
      questNum: number;
    }
  | {
      kind: "extract";
      markerId: string;
      extract: ExtractPoi;
    }
  | {
      kind: "transit";
      markerId: string;
      transit: TransitPoi;
    }
  | {
      kind: "btrStop";
      markerId: string;
      stop: BtrStopPoi;
    }
  | {
      kind: "switch";
      markerId: string;
      sw: SwitchPoi;
      linkedExtracts: string[];
    }
  | {
      kind: "lock";
      markerId: string;
      titleKo: string;
      titleEn: string;
      lockType?: string;
      needsPower: boolean;
      floors: string[];
      iconLink?: string;
      taskNameKo?: string;
    }
  | {
      kind: "pmcSpawn";
      markerId: string;
      spawn: PmcSpawnPoi;
    }
  | {
      kind: "scavSpawn";
      markerId: string;
      spawn: ScavSpawnPoi;
    }
  | {
      kind: "sniperSpawn";
      markerId: string;
      spawn: SniperScavSpawnPoi;
    }
  | {
      kind: "bossSpawn";
      markerId: string;
      spawn: BossSpawnPoi;
    };

interface PlottedQuestMarker {
  id: string;
  task: TarkovTask;
  objective: TaskObjective;
  coord: TaskCoordinate;
  color: string;
  questNum: number;
  cx: number;
  cy: number;
  polygonPoints: string;
  onCurrentFloor: boolean;
}

interface CustomMeasurePin {
  id: string;
  slot: 1 | 2;
  x: number;
  z: number;
  floorName: string;
  createdAt: number;
}

interface VisibleTile {
  key: string;
  url: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

function buildVisibleTiles(
  tilePath: string | null | undefined,
  tz: number,
  rasterMeta: RasterLayerMeta,
  pan: { x: number; y: number },
  zoom: number,
  vpSize: { width: number; height: number },
): VisibleTile[] {
  if (!tilePath || vpSize.width <= 0 || vpSize.height <= 0) return [];
  const spanX = rasterMeta.z0MaxX - rasterMeta.z0MinX;
  const spanY = rasterMeta.z0MaxY - rasterMeta.z0MinY;
  if (!spanX || !spanY) return [];

  const scaleX = rasterMeta.widthPx / spanX;
  const scaleY = rasterMeta.heightPx / spanY;
  const ts = rasterMeta.tileSize || 256;
  const pow = 2 ** tz;

  const visZ0MinX = rasterMeta.z0MinX + (-pan.x / zoom) / scaleX;
  const visZ0MaxX = rasterMeta.z0MinX + ((vpSize.width - pan.x) / zoom) / scaleX;
  const visZ0MinY = rasterMeta.z0MinY + (-pan.y / zoom) / scaleY;
  const visZ0MaxY = rasterMeta.z0MinY + ((vpSize.height - pan.y) / zoom) / scaleY;

  const txMin = Math.max(0, Math.floor((visZ0MinX * pow) / ts));
  const txMax = Math.floor((visZ0MaxX * pow) / ts);
  const tyMin = Math.max(0, Math.floor((visZ0MinY * pow) / ts));
  const tyMax = Math.floor((visZ0MaxY * pow) / ts);

  if (txMax < txMin || tyMax < tyMin) return [];
  if ((txMax - txMin + 1) * (tyMax - tyMin + 1) > 120) return [];

  const tiles: VisibleTile[] = [];
  for (let tx = txMin; tx <= txMax; tx++) {
    for (let ty = tyMin; ty <= tyMax; ty++) {
      const z0x0 = (tx * ts) / pow;
      const z0x1 = ((tx + 1) * ts) / pow;
      const z0y0 = (ty * ts) / pow;
      const z0y1 = ((ty + 1) * ts) / pow;

      const sx0 = (z0x0 - rasterMeta.z0MinX) * scaleX * zoom + pan.x;
      const sx1 = (z0x1 - rasterMeta.z0MinX) * scaleX * zoom + pan.x;
      const sy0 = (z0y0 - rasterMeta.z0MinY) * scaleY * zoom + pan.y;
      const sy1 = (z0y1 - rasterMeta.z0MinY) * scaleY * zoom + pan.y;

      const left = Math.floor(sx0);
      const top = Math.floor(sy0);
      const width = Math.max(1, Math.ceil(sx1) - left);
      const height = Math.max(1, Math.ceil(sy1) - top);

      tiles.push({
        key: `${tz}/${tx}/${ty}`,
        url: tilePath
          .replace("{z}", String(tz))
          .replace("{x}", String(tx))
          .replace("{y}", String(ty)),
        left,
        top,
        width,
        height,
      });
    }
  }
  return tiles;
}

function TeardropPinSvg({
  width,
  height,
  fill,
}: {
  width: number;
  height: number;
  fill: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 28 36"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path
        d="M14 1.5C7.65 1.5 2.5 6.65 2.5 13c0 8.2 10.2 20.5 11 21.5a.68.68 0 0 0 1 0C15.3 33.5 25.5 21.2 25.5 13 25.5 6.65 20.35 1.5 14 1.5Z"
        fill={fill}
        stroke="#0b0e12"
        strokeWidth="2.2"
        strokeLinejoin="round"
      />
      <circle cx="14" cy="13" r="8" fill="#0b0e12" />
    </svg>
  );
}

function ExtractPinSvg({ stroke, bg }: { stroke: string; bg: string }) {
  const path =
    "M6 2.5 H20 L23.5 6 V18.5 L20 22 H16.2 L13 26.8 L9.8 22 H6 L2.5 18.5 V6 Z";
  return (
    <svg
      width={24}
      height={27}
      viewBox="0 0 26 29"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path d={path} stroke="#0b0e12" strokeWidth="3.8" strokeLinejoin="round" />
      <path
        d={path}
        fill={bg}
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function TransitPinSvg({ stroke, bg }: { stroke: string; bg: string }) {
  const diamond = "M13 2.2 L23.2 12.2 L13 22.2 L2.8 12.2 Z";
  return (
    <svg
      width={24}
      height={28}
      viewBox="0 0 26 30"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path
        d="M9.8 19.5 L13 28.4 L16.2 19.5 Z"
        fill={stroke}
        stroke="#0b0e12"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path d={diamond} stroke="#0b0e12" strokeWidth="3.6" strokeLinejoin="round" />
      <path
        d={diamond}
        fill={bg}
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function BtrStopPinSvg({ stroke = "#a3e635", bg = "#18240c" }: { stroke?: string; bg?: string }) {
  const plate = "M4.5 2.5 H21.5 L23.8 5.2 V17.2 L20.8 20.2 H15 L13 26.8 L11 20.2 H5.2 L2.2 17.2 V5.2 Z";
  return (
    <svg
      width={26}
      height={29}
      viewBox="0 0 26 29"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path d={plate} stroke="#141415" strokeWidth="3.6" strokeLinejoin="round" />
      <path
        d={plate}
        fill={bg}
        stroke={stroke}
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SwitchPinSvg({ stroke = "#facc15", bg = "#261f09" }: { stroke?: string; bg?: string }) {
  const oct = "M8 2 H18 L23 7 V15 L18 20 H15 L13 26.5 L11 20 H8 L3 15 V7 Z";
  return (
    <svg
      width={24}
      height={27}
      viewBox="0 0 26 29"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path d={oct} stroke="#0b0e12" strokeWidth="3.6" strokeLinejoin="round" />
      <path
        d={oct}
        fill={bg}
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function LockPinSvg({
  stroke,
  bg,
  accent,
}: {
  stroke: string;
  bg: string;
  accent?: boolean;
}) {
  const hex = "M12 2.2 L20.2 6.8 V16.2 L12 20.8 L3.8 16.2 V6.8 Z";
  return (
    <svg
      width={22}
      height={26}
      viewBox="0 0 24 28"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path
        d="M9.4 19 L12 26.6 L14.6 19 Z"
        fill={stroke}
        stroke="#0b0e12"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <path d={hex} stroke="#0b0e12" strokeWidth="3.4" strokeLinejoin="round" />
      <path
        d={hex}
        fill={bg}
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {accent && (
        <path
          d="M12 4.5 L18.2 8 V15 L12 18.5 L5.8 15 V8 Z"
          fill="none"
          stroke="rgba(254, 240, 138, 0.35)"
          strokeWidth="1"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

function CustomMeasurePinSvg({ stroke, bg }: { stroke: string; bg: string }) {
  return (
    <svg
      width={28}
      height={28}
      viewBox="0 0 28 28"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      {/* Dark halo for contrast on bright/dark map tiles */}
      <circle cx="14" cy="14" r="9" stroke="#0b0e12" strokeWidth="4" />
      <path
        d="M14 1.5 V6 M14 22 V26.5 M1.5 14 H6 M22 14 H26.5"
        stroke="#0b0e12"
        strokeWidth="4"
        strokeLinecap="round"
      />
      {/* Tactical rangefinder reticle */}
      <circle cx="14" cy="14" r="9" fill={bg} stroke={stroke} strokeWidth="2" />
      <path
        d="M14 2 V6.2 M14 21.8 V26 M2 14 H6.2 M21.8 14 H26"
        stroke={stroke}
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle
        cx="14"
        cy="14"
        r="6.2"
        stroke={stroke}
        strokeOpacity="0.35"
        strokeWidth="1"
        strokeDasharray="2 2"
      />
    </svg>
  );
}

function PmcSpawnPinSvg({ stroke = "#38bdf8", bg = "#071e30" }: { stroke?: string; bg?: string }) {
  return (
    <svg
      width={20}
      height={20}
      viewBox="0 0 22 22"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <circle cx="11" cy="11" r="8.5" stroke="#0b0e12" strokeWidth="3.2" />
      <circle cx="11" cy="11" r="8.5" fill={bg} stroke={stroke} strokeWidth="1.8" />
    </svg>
  );
}

function ScavSpawnPinSvg({ stroke = "#f59e0b", bg = "#241706" }: { stroke?: string; bg?: string }) {
  const badgePath = "M5.5 2 H17.5 A3 3 0 0 1 20.5 5 V16 A3 3 0 0 1 17.5 19 H14 L11.5 24 L9 19 H5.5 A3 3 0 0 1 2.5 16 V5 A3 3 0 0 1 5.5 2 Z";
  return (
    <svg
      width={23}
      height={26}
      viewBox="0 0 23 26"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path d={badgePath} stroke="#0b0e12" strokeWidth="3.4" strokeLinejoin="round" />
      <path d={badgePath} fill={bg} stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function SniperSpawnPinSvg({ stroke = "#f43f5e", bg = "#2a0912" }: { stroke?: string; bg?: string }) {
  return (
    <svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <circle cx="12" cy="12" r="8.4" stroke="#0b0e12" strokeWidth="3.4" />
      <path
        d="M12 1 V4.2 M12 19.8 V23 M1 12 H4.2 M19.8 12 H23"
        stroke="#0b0e12"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="8.4" fill={bg} stroke={stroke} strokeWidth="1.8" />
      <path
        d="M12 1.2 V4.4 M12 19.6 V22.8 M1.2 12 H4.4 M19.6 12 H22.8"
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

function BossSpawnPinSvg({ stroke = "#c084fc", bg = "#220b34" }: { stroke?: string; bg?: string }) {
  const starCrest =
    "M14 1.6 L17.4 4.8 L22.2 4.3 L22.8 9 L26.4 12.1 L23.7 16.2 L24.3 20.8 L18.3 21.8 L14 28.4 L9.7 21.8 L3.7 20.8 L4.3 16.2 L1.6 12.1 L5.2 9 L5.8 4.3 L10.6 4.8 Z";
  return (
    <svg
      width={28}
      height={30}
      viewBox="0 0 28 30"
      fill="none"
      aria-hidden="true"
      style={{ display: "block" }}
    >
      <path d={starCrest} stroke="#0b0e12" strokeWidth="3.6" strokeLinejoin="round" />
      <path d={starCrest} fill={bg} stroke={stroke} strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function getBossPalette(category: string): { stroke: string; bg: string; badge: string } {
  if (category === "cultist") {
    return { stroke: "#818cf8", bg: "#141338", badge: "광신도" };
  }
  if (category === "rogue") {
    return { stroke: "#f472b6", bg: "#2d0d22", badge: "로그" };
  }
  if (category === "raider") {
    return { stroke: "#f472b6", bg: "#2d0d22", badge: "레이더" };
  }
  if (category === "faction") {
    return { stroke: "#f472b6", bg: "#2d0d22", badge: "진영 NPC" };
  }
  return { stroke: "#c084fc", bg: "#220b34", badge: "보스" };
}

function formatChancePct(val: number | null | undefined): string {
  if (val == null || Number.isNaN(val)) return "-";
  return `${Math.round(val * 100)}%`;
}

function getActiveBossChance(m: BossSpawnMember, isPve: boolean): number | null {
  return isPve
    ? m.spawnChancePve ?? m.spawnChanceRegular
    : m.spawnChanceRegular ?? m.spawnChancePve;
}

function PinFloatingLabel({
  markerId,
  label,
  borderColor,
  variantClass,
  offFloor,
  floorBadge,
  questBadge,
  showClose,
  onSelect,
  onClose,
}: {
  markerId: string;
  label: string;
  borderColor: string;
  variantClass?: string;
  offFloor?: boolean;
  floorBadge?: string;
  questBadge?: { num: number; color: string };
  showClose: boolean;
  onSelect: () => void;
  onClose: (markerId: string) => void;
}) {
  return (
    <div
      className={`pin-floating-label ${variantClass ?? ""} ${offFloor ? "off-floor" : ""}`}
      style={{ borderColor }}
    >
      <button
        type="button"
        className="pin-label-text"
        onClick={onSelect}
        title={label}
      >
        {questBadge && (
          <span
            className="pin-label-qnum"
            style={{ background: questBadge.color }}
          >
            {questBadge.num}
          </span>
        )}
        <span className="pin-label-name">{label}</span>
        {offFloor && floorBadge && (
          <span className="pin-label-floor">[{floorBadge}]</span>
        )}
      </button>
      {showClose && (
        <button
          type="button"
          className="pin-label-close"
          onClick={(e) => {
            e.stopPropagation();
            onClose(markerId);
          }}
          title="라벨 닫기"
          aria-label="라벨 닫기"
        >
          <X size={11} />
        </button>
      )}
    </div>
  );
}

export function MapViewer({
  mapConfig,
  mapPoi,
  interiorSpec,
  mapActiveTasks,
  completedObjectiveSet,
  hiddenTaskIds,
  overlays,
  gameMode = "regular",
  onUpdateOverlays,
  onToggleObjective,
  sidebarOpen,
  onToggleSidebar,
  focusRequest,
  onSelectFocusedTask,
  onOpenCutawayModal,
  playerLocation,
  playerTrail,
  playerLocationNonce,
  locationTracker,
  onClearPlayerLocation,
  onOpenSettings,
}: MapViewerProps) {
  const cal = mapConfig.calibration;
  const mapKey = mapConfig.canonicalMapKey;
  const floorLayers = interiorSpec?.floorLayers ?? [];
  const isPveMode = gameMode === "pve";

  const canSvg = Boolean(cal?.localSvgPath && cal?.svgViewBox);
  const canRaster = Boolean(cal?.rasterLayers && cal.rasterLayers.length > 0);

  const [renderMode, setRenderMode] = useState<RenderMode>(canSvg ? "svg" : "raster");
  const [activeFloorName, setActiveFloorName] = useState<string>("Ground Level");
  const [svgMarkup, setSvgMarkup] = useState<string>("");
  const [overlayPanelOpen, setOverlayPanelOpen] = useState(false);
  const [hoveredExtractId, setHoveredExtractId] = useState<string | null>(null);
  const [hoveredSpawnZoneId, setHoveredSpawnZoneId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetail | null>(null);
  const [pinnedLabelIds, setPinnedLabelIds] = useState<Set<string>>(() => new Set());
  const [customPins, setCustomPins] = useState<CustomMeasurePin[]>([]);
  const [pinLimitFlash, setPinLimitFlash] = useState(false);
  const pinLimitTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pinLimitTimerRef.current != null) {
        window.clearTimeout(pinLimitTimerRef.current);
      }
    };
  }, []);

  const triggerPinLimitFlash = useCallback(() => {
    setPinLimitFlash(true);
    if (pinLimitTimerRef.current != null) {
      window.clearTimeout(pinLimitTimerRef.current);
    }
    pinLimitTimerRef.current = window.setTimeout(() => {
      setPinLimitFlash(false);
      pinLimitTimerRef.current = null;
    }, 2000);
  }, []);

  const removeCustomPin = useCallback((id: string) => {
    setCustomPins((prev) => prev.filter((p) => p.id !== id));
    setPinLimitFlash(false);
  }, []);

  const clearCustomPins = useCallback(() => {
    setCustomPins([]);
    setPinLimitFlash(false);
  }, []);

  const openPinLabel = useCallback(
    (markerId: string) => {
      if (overlays.pinLabels) return;
      setPinnedLabelIds((prev) => {
        if (prev.has(markerId)) return prev;
        const next = new Set(prev);
        next.add(markerId);
        return next;
      });
    },
    [overlays.pinLabels],
  );

  const closePinLabel = useCallback((markerId: string) => {
    setPinnedLabelIds((prev) => {
      if (!prev.has(markerId)) return prev;
      const next = new Set(prev);
      next.delete(markerId);
      return next;
    });
    setSelectedDetail((prev) => (prev?.markerId === markerId ? null : prev));
  }, []);

  const clearPinnedLabels = useCallback(() => {
    setPinnedLabelIds(new Set());
  }, []);

  const handleTogglePinLabels = useCallback(
    (nextVal: boolean) => {
      if (!nextVal) {
        setPinnedLabelIds(new Set());
      }
      onUpdateOverlays({ ...overlays, pinLabels: nextVal });
    },
    [overlays, onUpdateOverlays],
  );

  const [vpSize, setVpSize] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const lastHandledNonceRef = useRef<number>(0);
  const lastHandledPlayerNonceRef = useRef<number>(0);
  const lastInitMapRef = useRef<string>("");
  const initialFitDoneRef = useRef<string>("");

  // Observe viewport size in CSS pixels so SVG viewBox & 1:1 markers render natively without CSS scale()
  useLayoutEffect(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const measure = () => {
      const rect = vp.getBoundingClientRect();
      setVpSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 && Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(vp);
    return () => ro.disconnect();
  }, []);

  const svgInner = useMemo(() => (svgMarkup ? extractSvgInner(svgMarkup) : ""), [svgMarkup]);

  // Active quest marker counts per floor on this map
  const activeQuestFloorCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const t of mapActiveTasks) {
      if (hiddenTaskIds.has(t.id)) continue;
      for (const o of t.objectives) {
        if (completedObjectiveSet.has(o.id)) continue;
        for (const c of o.coordinates) {
          if (c.canonicalMapKey !== mapKey) continue;
          for (const fl of c.floor || ["Ground Level"]) {
            counts[fl] = (counts[fl] ?? 0) + 1;
          }
        }
      }
    }
    return counts;
  }, [mapActiveTasks, hiddenTaskIds, mapKey, completedObjectiveSet]);

  const activeFloorSpec: FloorLayerSpec | undefined = useMemo(
    () =>
      floorLayers.find((f) => f.nameEn === activeFloorName) ??
      floorLayers.find((f) => f.isBase) ??
      floorLayers[0],
    [floorLayers, activeFloorName],
  );

  const baseFloorSpec: FloorLayerSpec | undefined = useMemo(
    () => floorLayers.find((f) => f.isBase) ?? floorLayers[0],
    [floorLayers],
  );

  const activeRasterMeta: RasterLayerMeta | null = useMemo(() => {
    if (!cal?.rasterLayers?.length) return null;
    if (activeFloorSpec?.rasterFile) {
      const exact = cal.rasterLayers.find((r) => r.file === activeFloorSpec.rasterFile);
      if (exact) return exact;
    }
    return cal.rasterLayers[0];
  }, [cal, activeFloorSpec]);

  const baseRasterMeta: RasterLayerMeta | null = useMemo(() => {
    if (!cal?.rasterLayers?.length) return null;
    if (baseFloorSpec?.rasterFile) {
      const exact = cal.rasterLayers.find((r) => r.file === baseFloorSpec.rasterFile);
      if (exact) return exact;
    }
    return cal.rasterLayers[0];
  }, [cal, baseFloorSpec]);

  // Stage dimensions in current render mode
  const stageSize = useMemo(() => {
    if (renderMode === "svg" && cal?.svgViewBox) {
      return { width: cal.svgViewBox.width, height: cal.svgViewBox.height };
    }
    if (activeRasterMeta) {
      return { width: activeRasterMeta.widthPx, height: activeRasterMeta.heightPx };
    }
    if (cal?.svgViewBox) {
      return { width: cal.svgViewBox.width, height: cal.svgViewBox.height };
    }
    return { width: 1000, height: 1000 };
  }, [renderMode, cal, activeRasterMeta]);

  const fitZoom = useMemo(() => {
    if (vpSize.width <= 0 || vpSize.height <= 0) return 1;
    return Math.min(
      (vpSize.width - 72) / stageSize.width,
      (vpSize.height - 72) / stageSize.height,
    );
  }, [vpSize, stageSize]);

  const minZoom = Math.max(0.05, fitZoom * 0.55);
  const maxZoom = Math.max(8, fitZoom * 18);

  const clampZoom = useCallback(
    (z: number) => Math.max(minZoom, Math.min(maxZoom, z)),
    [minZoom, maxZoom],
  );

  const fitBoxToViewport = useCallback(
    (bx: number, by: number, bw: number, bh: number, padding = 40) => {
      const vp = viewportRef.current;
      if (!vp || bw <= 0 || bh <= 0) return;
      const rect = vp.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const rawZoom = Math.min(
        (rect.width - padding * 2) / bw,
        (rect.height - padding * 2) / bh,
      );
      const nextZoom = Math.max(minZoom, Math.min(maxZoom, rawZoom));
      setZoom(nextZoom);
      setPan({
        x: rect.width / 2 - (bx + bw / 2) * nextZoom,
        y: rect.height / 2 - (by + bh / 2) * nextZoom,
      });
    },
    [minZoom, maxZoom],
  );

  const focusCanvasPoint = useCallback(
    (cx: number, cy: number, minZoomFactor = 2.6) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const targetZoom = Math.max(zoom, Math.min(maxZoom, fitZoom * minZoomFactor));
      setZoom(targetZoom);
      setPan({
        x: rect.width / 2 - cx * targetZoom,
        y: rect.height / 2 - cy * targetZoom,
      });
    },
    [zoom, fitZoom, maxZoom],
  );

  // Initialize map renderMode and smart default floor when map changes
  useEffect(() => {
    if (lastInitMapRef.current === mapKey) return;
    lastInitMapRef.current = mapKey;

    setSelectedDetail(null);
    setPinnedLabelIds(new Set());
    setCustomPins([]);
    setPinLimitFlash(false);

    let bestFloor = baseFloorSpec?.nameEn ?? "Ground Level";
    let bestCount = 0;
    for (const fl of floorLayers) {
      const cnt = activeQuestFloorCounts[fl.nameEn] ?? 0;
      if (cnt > bestCount) {
        bestCount = cnt;
        bestFloor = fl.nameEn;
      }
    }
    const chosenSpec = floorLayers.find((f) => f.nameEn === bestFloor);

    let initialMode: RenderMode = canSvg ? "svg" : "raster";
    if (chosenSpec) {
      const hasSvg = chosenSpec.svgShowGroups.length > 0;
      const hasRaster = Boolean(chosenSpec.rasterFile);
      if (initialMode === "svg" && !hasSvg && hasRaster) initialMode = "raster";
      if (initialMode === "raster" && !hasRaster && hasSvg) initialMode = "svg";
    }
    setRenderMode(initialMode);
    setActiveFloorName(bestFloor);
  }, [mapKey, canSvg, floorLayers, baseFloorSpec, activeQuestFloorCounts]);

  // Perform initial fit once vpSize is ready for the active map
  useEffect(() => {
    if (vpSize.width <= 0 || vpSize.height <= 0) return;
    if (initialFitDoneRef.current === mapKey) return;
    initialFitDoneRef.current = mapKey;
    fitBoxToViewport(0, 0, stageSize.width, stageSize.height, 36);
  }, [mapKey, vpSize, stageSize, fitBoxToViewport]);

  // Load SVG text when map has localSvgPath
  useEffect(() => {
    let cancelled = false;
    if (!cal?.localSvgPath) {
      setSvgMarkup("");
      return;
    }
    loadSvgText(cal.localSvgPath)
      .then((txt) => {
        if (!cancelled) setSvgMarkup(txt);
      })
      .catch((err) => {
        console.error("SVG load error:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [cal?.localSvgPath]);

  // Handle focus requests coming from MapSidebar (auto floor switch + zoom)
  useEffect(() => {
    if (!focusRequest || focusRequest.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = focusRequest.nonce;

    let targetMode = renderMode;
    if (focusRequest.floor) {
      const targetSpec = floorLayers.find((f) => f.nameEn === focusRequest.floor);
      if (targetSpec) {
        setActiveFloorName(targetSpec.nameEn);
        if (targetMode === "svg" && targetSpec.svgShowGroups.length === 0 && targetSpec.rasterFile) {
          targetMode = "raster";
          setRenderMode("raster");
        } else if (targetMode === "raster" && !targetSpec.rasterFile && targetSpec.svgShowGroups.length > 0) {
          targetMode = "svg";
          setRenderMode("svg");
        }
      }
    }

    if (focusRequest.taskId) {
      onSelectFocusedTask(focusRequest.taskId);
    }

    if (!overlays.pinLabels && focusRequest.taskId) {
      const targetTask = mapActiveTasks.find((t) => t.id === focusRequest.taskId);
      if (targetTask) {
        const idsToOpen: string[] = [];
        if (focusRequest.keyId) {
          for (const nk of targetTask.neededKeys || []) {
            if (nk.canonicalMapKey !== mapKey) continue;
            for (const k of nk.keys) {
              if (k.id !== focusRequest.keyId) continue;
              (k.lockLocations || []).forEach((_, lIdx) => {
                idsToOpen.push(`qkey:${targetTask.id}:${k.id}:${lIdx}`);
              });
            }
          }
        } else {
          for (const obj of targetTask.objectives) {
            if (focusRequest.objectiveId && obj.id !== focusRequest.objectiveId) continue;
            obj.coordinates.forEach((c, cIdx) => {
              if (c.canonicalMapKey === mapKey) {
                idsToOpen.push(`${targetTask.id}:${obj.id}:${cIdx}`);
              }
            });
          }
        }
        if (idsToOpen.length > 0) {
          setPinnedLabelIds((prev) => {
            const next = new Set(prev);
            for (const id of idsToOpen) next.add(id);
            return next;
          });
        }
      }
    }

    if (focusRequest.projected && cal) {
      const rasterRef =
        targetMode === "raster"
          ? cal.rasterLayers.find(
              (r) => r.file === floorLayers.find((f) => f.nameEn === focusRequest.floor)?.rasterFile,
            ) ?? activeRasterMeta
          : null;
      const pt = projectPointToCanvas(focusRequest.projected, targetMode, cal, rasterRef);
      if (pt) {
        requestAnimationFrame(() => focusCanvasPoint(pt.x, pt.y, 2.8));
      }
    }
  }, [
    focusRequest,
    renderMode,
    floorLayers,
    cal,
    activeRasterMeta,
    focusCanvasPoint,
    onSelectFocusedTask,
    overlays.pinLabels,
    mapActiveTasks,
    mapKey,
  ]);

  const handleSelectFloor = (fl: FloorLayerSpec) => {
    setActiveFloorName(fl.nameEn);
    const hasSvg = fl.svgShowGroups.length > 0;
    const hasRaster = Boolean(fl.rasterFile);
    if (renderMode === "svg" && !hasSvg && hasRaster) {
      setRenderMode("raster");
    } else if (renderMode === "raster" && !hasRaster && hasSvg) {
      setRenderMode("svg");
    }
  };

  const handleSwitchMode = (nextMode: RenderMode) => {
    if (nextMode === renderMode) return;
    const prevW = stageSize.width;
    const prevH = stageSize.height;
    setRenderMode(nextMode);

    if (activeFloorSpec) {
      if (nextMode === "svg" && activeFloorSpec.svgShowGroups.length === 0 && baseFloorSpec) {
        setActiveFloorName(baseFloorSpec.nameEn);
      } else if (nextMode === "raster" && !activeFloorSpec.rasterFile && baseFloorSpec?.rasterFile) {
        setActiveFloorName(baseFloorSpec.nameEn);
      }
    }

    const nextW =
      nextMode === "svg" && cal?.svgViewBox
        ? cal.svgViewBox.width
        : activeRasterMeta?.widthPx ?? prevW;
    const nextH =
      nextMode === "svg" && cal?.svgViewBox
        ? cal.svgViewBox.height
        : activeRasterMeta?.heightPx ?? prevH;

    // Fit cleanly with exact new stage dimensions on next frame
    const vp = viewportRef.current;
    if (vp && nextW > 0 && nextH > 0) {
      const rect = vp.getBoundingClientRect();
      const rawZoom = Math.min((rect.width - 72) / nextW, (rect.height - 72) / nextH);
      const nextFit = Math.max(0.05, rawZoom);
      setZoom(nextFit);
      setPan({
        x: rect.width / 2 - (nextW / 2) * nextFit,
        y: rect.height / 2 - (nextH / 2) * nextFit,
      });
    }
  };

  // Dynamic CSS for toggling SVG <g id="..."> floors directly under #tarkov-svg-stage-${mapKey}
  const svgFloorCss = useMemo(() => {
    if (renderMode !== "svg" || !activeFloorSpec) return "";
    const stageSel = `#tarkov-svg-stage-${mapKey}`;
    const baseGroups = baseFloorSpec?.svgShowGroups ?? [];
    const activeGroups = activeFloorSpec.svgShowGroups ?? [];

    const rules: string[] = [`${stageSel} > g[id] { display: none; }`];
    for (const gid of baseGroups) {
      rules.push(
        `${stageSel} > g#${CSS.escape(gid)} { display: inline; opacity: ${
          activeFloorSpec.svgDimBase ? 0.24 : 1
        }; }`,
      );
    }
    for (const gid of activeGroups) {
      rules.push(`${stageSel} > g#${CSS.escape(gid)} { display: inline; opacity: 1; }`);
    }
    return rules.join("\n");
  }, [renderMode, activeFloorSpec, baseFloorSpec, mapKey]);

  // High-zoom crisp tile streaming when zoomed past local PNG native zoom
  const highZoomTiles = useMemo(() => {
    if (renderMode !== "raster" || !cal || !activeRasterMeta || vpSize.width <= 0) {
      return { base: [] as VisibleTile[], overlay: [] as VisibleTile[] };
    }
    const spanX = activeRasterMeta.z0MaxX - activeRasterMeta.z0MinX;
    if (!spanX) return { base: [], overlay: [] };
    const scaleX = activeRasterMeta.widthPx / spanX;
    const dpr = Math.min(typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1, 2);
    const desiredTileZ = Math.min(
      cal.maxZoom,
      Math.max(cal.minZoom, Math.ceil(Math.log2(Math.max(0.01, zoom * scaleX * dpr)))),
    );
    if (desiredTileZ <= activeRasterMeta.zoom) {
      return { base: [], overlay: [] };
    }

    if (activeRasterMeta.isOverlay && baseRasterMeta) {
      return {
        base: buildVisibleTiles(baseFloorSpec?.tilePath, desiredTileZ, baseRasterMeta, pan, zoom, vpSize),
        overlay: buildVisibleTiles(activeFloorSpec?.tilePath, desiredTileZ, activeRasterMeta, pan, zoom, vpSize),
      };
    }

    return {
      base: buildVisibleTiles(
        activeFloorSpec?.tilePath ?? cal.tilePath,
        desiredTileZ,
        activeRasterMeta,
        pan,
        zoom,
        vpSize,
      ),
      overlay: [],
    };
  }, [renderMode, cal, activeRasterMeta, baseRasterMeta, activeFloorSpec, baseFloorSpec, pan, zoom, vpSize]);

  // Plotted Quest Markers & Polygons (in stage coordinates)
  const plottedQuests = useMemo<PlottedQuestMarker[]>(() => {
    if (!cal || !overlays.quests) return [];
    const out: PlottedQuestMarker[] = [];

    mapActiveTasks.forEach((task, idx) => {
      if (hiddenTaskIds.has(task.id)) return;
      const color = getQuestColor(idx);
      const questNum = idx + 1;

      task.objectives.forEach((obj) => {
        if (completedObjectiveSet.has(obj.id)) return;
        obj.coordinates.forEach((coord, cIdx) => {
          if (coord.canonicalMapKey !== mapKey) return;
          const pt = projectPointToCanvas(coord.projected, renderMode, cal, activeRasterMeta);
          if (!pt) return;

          const polygonPts = (coord.outline || [])
            .map((v) => projectPointToCanvas(v.projected, renderMode, cal, activeRasterMeta))
            .filter((p): p is { x: number; y: number } => Boolean(p))
            .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
            .join(" ");

          const floors = coord.floor?.length ? coord.floor : ["Ground Level"];
          const onCurrentFloor = floors.includes(activeFloorName);

          out.push({
            id: `${task.id}:${obj.id}:${cIdx}`,
            task,
            objective: obj,
            coord,
            color,
            questNum,
            cx: pt.x,
            cy: pt.y,
            polygonPoints: polygonPts,
            onCurrentFloor,
          });
        });
      });
    });

    return out.sort((a, b) => Number(a.onCurrentFloor) - Number(b.onCurrentFloor));
  }, [cal, overlays.quests, mapActiveTasks, hiddenTaskIds, mapKey, renderMode, activeRasterMeta, activeFloorName, completedObjectiveSet]);

  // Required keys for active quests on this map
  const activeQuestLockPins = useMemo(() => {
    if (!cal || !overlays.quests) return [];
    const items: {
      id: string;
      keyNameKo: string;
      keyNameEn: string;
      shortName: string;
      iconLink?: string;
      taskNameKo: string;
      lock: LockLocationRef;
      cx: number;
      cy: number;
      onCurrentFloor: boolean;
    }[] = [];

    for (const task of mapActiveTasks) {
      if (hiddenTaskIds.has(task.id)) continue;
      const mapObjs = task.objectives.filter(
        (o) =>
          o.coordinates.some((c) => c.canonicalMapKey === mapKey) ||
          o.maps.some((m) => m.canonicalMapKey === mapKey),
      );
      if (mapObjs.length > 0 && mapObjs.every((o) => completedObjectiveSet.has(o.id))) {
        continue;
      }
      for (const nk of task.neededKeys || []) {
        if (nk.canonicalMapKey !== mapKey) continue;
        for (const k of nk.keys) {
          (k.lockLocations || []).forEach((loc, lIdx) => {
            const pt = projectPointToCanvas(loc.projected, renderMode, cal, activeRasterMeta);
            if (!pt) return;
            const floors = loc.floor?.length ? loc.floor : ["Ground Level"];
            items.push({
              id: `qkey:${task.id}:${k.id}:${lIdx}`,
              keyNameKo: k.nameKo,
              keyNameEn: k.nameEn,
              shortName: k.shortNameKo || k.shortNameEn || k.nameKo,
              iconLink: k.iconLink,
              taskNameKo: task.nameKo,
              lock: loc,
              cx: pt.x,
              cy: pt.y,
              onCurrentFloor: floors.includes(activeFloorName),
            });
          });
        }
      }
    }
    return items;
  }, [cal, overlays.quests, mapActiveTasks, hiddenTaskIds, mapKey, renderMode, activeRasterMeta, activeFloorName, completedObjectiveSet]);

  // Extracts (PMC + Shared + optional Scav)
  const plottedExtracts = useMemo(() => {
    if (!cal || !mapPoi) return [];
    const out: {
      extract: ExtractPoi;
      cx: number;
      cy: number;
      polygonPoints: string;
      onCurrentFloor: boolean;
    }[] = [];

    for (const ex of mapPoi.extracts) {
      const isPmcOrShared = ex.faction === "pmc" || ex.faction === "shared";
      const isScav = ex.faction === "scav";
      if (isPmcOrShared && !overlays.pmcExtracts) continue;
      if (isScav && !overlays.scavExtracts) continue;
      if (!isPmcOrShared && !isScav && !overlays.pmcExtracts) continue;

      const pt = projectPointToCanvas(ex.projected, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      const polygonPoints = (ex.outline || [])
        .map((v) => projectPointToCanvas(v.projected, renderMode, cal, activeRasterMeta))
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" ");
      const floors = ex.floor?.length ? ex.floor : ["Ground Level"];
      out.push({
        extract: ex,
        cx: pt.x,
        cy: pt.y,
        polygonPoints,
        onCurrentFloor: floors.includes(activeFloorName),
      });
    }
    return out;
  }, [cal, mapPoi, overlays.pmcExtracts, overlays.scavExtracts, renderMode, activeRasterMeta, activeFloorName]);

  // Transits
  const plottedTransits = useMemo(() => {
    if (!cal || !mapPoi || !overlays.transits) return [];
    return mapPoi.transits
      .map((tr) => {
        const pt = projectPointToCanvas(tr.projected, renderMode, cal, activeRasterMeta);
        if (!pt) return null;
        return { transit: tr, cx: pt.x, cy: pt.y };
      })
      .filter((x): x is { transit: TransitPoi; cx: number; cy: number } => Boolean(x));
  }, [cal, mapPoi, overlays.transits, renderMode, activeRasterMeta]);

  // BTR-82A Stop Locations
  const plottedBtrStops = useMemo(() => {
    if (!cal || !overlays.btrStops || !mapPoi?.btrStops?.length) return [];
    return mapPoi.btrStops
      .map((bs) => {
        const pt = projectPointToCanvas(bs.projected, renderMode, cal, activeRasterMeta);
        if (!pt) return null;
        const floors = bs.floor?.length ? bs.floor : ["Ground Level"];
        return {
          stop: bs,
          cx: pt.x,
          cy: pt.y,
          onCurrentFloor: floors.includes(activeFloorName),
        };
      })
      .filter(
        (x): x is { stop: BtrStopPoi; cx: number; cy: number; onCurrentFloor: boolean } =>
          Boolean(x),
      );
  }, [cal, mapPoi, overlays.btrStops, renderMode, activeRasterMeta, activeFloorName]);

  // Power Switches overlay
  const plottedSwitches = useMemo(() => {
    if (!cal || !overlays.switches || !mapPoi?.switches?.length) return [];
    return mapPoi.switches
      .map((sw) => {
        const pt = projectPointToCanvas(sw.projected, renderMode, cal, activeRasterMeta);
        if (!pt) return null;
        const floors = sw.floor?.length ? sw.floor : ["Ground Level"];
        const linkedExtracts = mapPoi.extracts
          .filter((ex) => (ex.switches ?? []).includes(sw.id))
          .map((ex) => ex.nameKo || ex.nameEn);
        return {
          sw,
          cx: pt.x,
          cy: pt.y,
          onCurrentFloor: floors.includes(activeFloorName),
          linkedExtracts,
        };
      })
      .filter(
        (
          x,
        ): x is {
          sw: SwitchPoi;
          cx: number;
          cy: number;
          onCurrentFloor: boolean;
          linkedExtracts: string[];
        } => Boolean(x),
      );
  }, [cal, mapPoi, overlays.switches, renderMode, activeRasterMeta, activeFloorName]);

  // All Locked Doors overlay
  const plottedLocks = useMemo(() => {
    if (!cal || !mapPoi || !overlays.locks) return [];
    return mapPoi.locks
      .map((lk, idx) => {
        const pt = projectPointToCanvas(lk.projected, renderMode, cal, activeRasterMeta);
        if (!pt) return null;
        const floors = lk.floor?.length ? lk.floor : ["Ground Level"];
        return {
          id: `lock:${lk.keyId}:${idx}`,
          lock: lk,
          cx: pt.x,
          cy: pt.y,
          onCurrentFloor: floors.includes(activeFloorName),
        };
      })
      .filter(
        (x): x is { id: string; lock: LockPoi; cx: number; cy: number; onCurrentFloor: boolean } =>
          Boolean(x),
      );
  }, [cal, mapPoi, overlays.locks, renderMode, activeRasterMeta, activeFloorName]);

  // Floor-matched store / room labels
  const plottedLabels = useMemo(() => {
    if (!cal || !overlays.labels) return [];
    const out: { id: string; text: string; cx: number; cy: number; rotation: number }[] = [];
    cal.labels.forEach((lbl, idx) => {
      const fl = resolveLabelFloor(lbl, cal);
      if (fl !== activeFloorName) return;
      const pt = projectWorldXZToCanvas(lbl.position[0], lbl.position[1], renderMode, cal, activeRasterMeta);
      if (!pt) return;
      out.push({
        id: `lbl:${idx}`,
        text: lbl.text,
        cx: pt.x,
        cy: pt.y,
        rotation: lbl.rotation ?? 0,
      });
    });
    return out;
  }, [cal, overlays.labels, activeFloorName, renderMode, activeRasterMeta]);

  // Hazards polygons
  const plottedHazards = useMemo(() => {
    if (!cal || !mapPoi || !overlays.hazards) return [];
    return mapPoi.hazards
      .map((hz, idx) => {
        const pts = (hz.outline || [])
          .map((v) => projectPointToCanvas(v.projected, renderMode, cal, activeRasterMeta))
          .filter((p): p is { x: number; y: number } => Boolean(p))
          .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
          .join(" ");
        return pts ? { id: `hz:${idx}`, pts, label: hz.nameKo } : null;
      })
      .filter((x): x is { id: string; pts: string; label: string } => Boolean(x));
  }, [cal, mapPoi, overlays.hazards, renderMode, activeRasterMeta]);

  // PMC Spawns overlay
  const plottedPmcSpawns = useMemo(() => {
    if (!cal || !overlays.pmcSpawns || !mapPoi?.pmcSpawns?.length) return [];
    const out: {
      spawn: PmcSpawnPoi;
      cx: number;
      cy: number;
      onCurrentFloor: boolean;
    }[] = [];
    for (const sp of mapPoi.pmcSpawns) {
      const pt = projectPointToCanvas(sp.projected, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      const floors = sp.floor?.length ? sp.floor : ["Ground Level"];
      out.push({
        spawn: sp,
        cx: pt.x,
        cy: pt.y,
        onCurrentFloor: floors.includes(activeFloorName),
      });
    }
    return out;
  }, [cal, mapPoi, overlays.pmcSpawns, renderMode, activeRasterMeta, activeFloorName]);

  // Scav Major Spawns overlay (with zone polygons)
  const plottedScavSpawns = useMemo(() => {
    if (!cal || !overlays.scavSpawns || !mapPoi?.scavSpawns?.length) return [];
    const out: {
      spawn: ScavSpawnPoi;
      cx: number;
      cy: number;
      polygonPoints: string;
      onCurrentFloor: boolean;
    }[] = [];
    for (const sp of mapPoi.scavSpawns) {
      const pt = projectPointToCanvas(sp.projected, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      const polygonPoints = (sp.outline || [])
        .map((v) => projectPointToCanvas(v.projected, renderMode, cal, activeRasterMeta))
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" ");
      const floors = sp.floor?.length ? sp.floor : ["Ground Level"];
      out.push({
        spawn: sp,
        cx: pt.x,
        cy: pt.y,
        polygonPoints,
        onCurrentFloor: floors.includes(activeFloorName),
      });
    }
    return out;
  }, [cal, mapPoi, overlays.scavSpawns, renderMode, activeRasterMeta, activeFloorName]);

  // Sniper Scav Spawns overlay
  const plottedSniperScavSpawns = useMemo(() => {
    if (!cal || !overlays.sniperScavSpawns || !mapPoi?.sniperScavSpawns?.length) return [];
    const out: {
      spawn: SniperScavSpawnPoi;
      cx: number;
      cy: number;
      onCurrentFloor: boolean;
    }[] = [];
    for (const sp of mapPoi.sniperScavSpawns) {
      const pt = projectPointToCanvas(sp.projected, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      const floors = sp.floor?.length ? sp.floor : ["Ground Level"];
      out.push({
        spawn: sp,
        cx: pt.x,
        cy: pt.y,
        onCurrentFloor: floors.includes(activeFloorName),
      });
    }
    return out;
  }, [cal, mapPoi, overlays.sniperScavSpawns, renderMode, activeRasterMeta, activeFloorName]);

  // Boss Spawns overlay (with zone polygons)
  const plottedBossSpawns = useMemo(() => {
    if (!cal || !overlays.bossSpawns || !mapPoi?.bossSpawns?.length) return [];
    const out: {
      spawn: BossSpawnPoi;
      cx: number;
      cy: number;
      polygonPoints: string;
      onCurrentFloor: boolean;
    }[] = [];
    for (const sp of mapPoi.bossSpawns) {
      const pt = projectPointToCanvas(sp.projected, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      const polygonPoints = (sp.outline || [])
        .map((v) => projectPointToCanvas(v.projected, renderMode, cal, activeRasterMeta))
        .filter((p): p is { x: number; y: number } => Boolean(p))
        .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
        .join(" ");
      const floors = sp.floor?.length ? sp.floor : ["Ground Level"];
      out.push({
        spawn: sp,
        cx: pt.x,
        cy: pt.y,
        polygonPoints,
        onCurrentFloor: floors.includes(activeFloorName),
      });
    }
    return out;
  }, [cal, mapPoi, overlays.bossSpawns, renderMode, activeRasterMeta, activeFloorName]);

  const activeSpawnLayerCount =
    Number(Boolean(overlays.pmcSpawns)) +
    Number(Boolean(overlays.scavSpawns)) +
    Number(Boolean(overlays.sniperScavSpawns)) +
    Number(Boolean(overlays.bossSpawns));

  const getFloorDisplayNameKo = useCallback(
    (flName: string): string => {
      if (mapKey === "interchange") {
        if (flName === "Ground Level") return "지하주차장";
        if (flName === "2nd Floor") return "몰 1층";
        if (flName === "3rd Floor") return "몰 2층";
      }
      const spec = floorLayers.find((f) => f.nameEn === flName);
      return spec?.nameKo ?? (flName === "Ground Level" ? "지상 / 1층" : flName);
    },
    [mapKey, floorLayers],
  );

  // Projected player position, facing direction, and floor resolution from EFT screenshot
  const plottedPlayer = useMemo(() => {
    if (!playerLocation || !cal) return null;
    const inBounds = isWorldPointInMapBounds(playerLocation.x, playerLocation.z, cal, 60);
    const floorName = resolveWorldFloor(
      playerLocation.x,
      playerLocation.y,
      playerLocation.z,
      cal,
      baseFloorSpec?.nameEn ?? "Ground Level",
    );
    const floorLabelKo = getFloorDisplayNameKo(floorName);
    const mapHeadingDeg =
      playerLocation.worldYawDeg != null
        ? computeMapHeadingDeg(playerLocation.worldYawDeg, cal)
        : null;
    const pt = projectWorldXZToCanvas(
      playerLocation.x,
      playerLocation.z,
      renderMode,
      cal,
      activeRasterMeta,
    );
    if (!pt) return null;
    return {
      cx: pt.x,
      cy: pt.y,
      inBounds,
      floorName,
      floorLabelKo,
      onCurrentFloor: floorName === activeFloorName,
      mapHeadingDeg,
    };
  }, [
    playerLocation,
    cal,
    baseFloorSpec,
    getFloorDisplayNameKo,
    renderMode,
    activeRasterMeta,
    activeFloorName,
  ]);

  const plottedPlayerTrail = useMemo(() => {
    if (!cal || !locationTracker.showTrail || playerTrail.length < 2) return [];
    const pts: { x: number; y: number }[] = [];
    for (const item of playerTrail) {
      if (!isWorldPointInMapBounds(item.x, item.z, cal, 60)) continue;
      const pt = projectWorldXZToCanvas(item.x, item.z, renderMode, cal, activeRasterMeta);
      if (pt) pts.push(pt);
    }
    return pts;
  }, [cal, locationTracker.showTrail, playerTrail, renderMode, activeRasterMeta]);

  const plottedCustomPins = useMemo(() => {
    if (!cal || customPins.length === 0) return [];
    const out: { pin: CustomMeasurePin; cx: number; cy: number }[] = [];
    for (const pin of customPins) {
      const pt = projectWorldXZToCanvas(pin.x, pin.z, renderMode, cal, activeRasterMeta);
      if (!pt) continue;
      out.push({ pin, cx: pt.x, cy: pt.y });
    }
    return out;
  }, [cal, customPins, renderMode, activeRasterMeta]);

  const pinPairMeasure = useMemo(() => {
    if (plottedCustomPins.length !== 2) return null;
    const [p1, p2] = plottedCustomPins;
    return {
      p1,
      p2,
      distanceM: computeWorldDistance2D(p1.pin.x, p1.pin.z, p2.pin.x, p2.pin.z),
      bearingDeg: computeMapBearingDeg(p1.pin.x, p1.pin.z, p2.pin.x, p2.pin.z, cal),
    };
  }, [plottedCustomPins, cal]);

  const playerPinMeasures = useMemo(() => {
    if (!playerLocation || !plottedPlayer || !plottedPlayer.inBounds || plottedCustomPins.length === 0) {
      return [];
    }
    return plottedCustomPins.map(({ pin, cx, cy }) => ({
      pin,
      cx,
      cy,
      distanceM: computeWorldDistance2D(playerLocation.x, playerLocation.z, pin.x, pin.z),
      bearingDeg: computeMapBearingDeg(playerLocation.x, playerLocation.z, pin.x, pin.z, cal),
    }));
  }, [playerLocation, plottedPlayer, plottedCustomPins, cal]);

  const placeCustomPinAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const vp = viewportRef.current;
      if (!vp || !cal) return;
      const rect = vp.getBoundingClientRect();
      const cx = (clientX - rect.left - pan.x) / zoom;
      const cy = (clientY - rect.top - pan.y) / zoom;
      if (
        cx < -stageSize.width * 0.2 ||
        cx > stageSize.width * 1.2 ||
        cy < -stageSize.height * 0.2 ||
        cy > stageSize.height * 1.2
      ) {
        return;
      }
      const worldPt = canvasToWorldXZ(cx, cy, renderMode, cal, activeRasterMeta);
      if (!worldPt) return;

      setCustomPins((prev) => {
        if (prev.length >= 2) {
          triggerPinLimitFlash();
          return prev;
        }
        const slot: 1 | 2 = prev.some((p) => p.slot === 1) ? 2 : 1;
        const next: CustomMeasurePin = {
          id: `cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          slot,
          x: worldPt.x,
          z: worldPt.z,
          floorName: activeFloorName,
          createdAt: Date.now(),
        };
        return [...prev, next].sort((a, b) => a.slot - b.slot);
      });
    },
    [cal, pan.x, pan.y, zoom, stageSize.width, stageSize.height, renderMode, activeRasterMeta, activeFloorName, triggerPinLimitFlash],
  );

  // Auto floor switch & auto pan when a new player screenshot arrives
  useEffect(() => {
    if (
      vpSize.width <= 0 ||
      vpSize.height <= 0 ||
      initialFitDoneRef.current !== mapKey ||
      lastInitMapRef.current !== mapKey
    ) {
      return;
    }
    if (playerLocationNonce === 0 || playerLocationNonce === lastHandledPlayerNonceRef.current) {
      return;
    }
    lastHandledPlayerNonceRef.current = playerLocationNonce;

    if (!playerLocation || !plottedPlayer || !plottedPlayer.inBounds || !cal) {
      return;
    }

    let targetMode = renderMode;
    if (locationTracker.autoSwitchFloor) {
      const flSpec = floorLayers.find((f) => f.nameEn === plottedPlayer.floorName);
      if (flSpec) {
        setActiveFloorName(flSpec.nameEn);
        if (targetMode === "svg" && flSpec.svgShowGroups.length === 0 && flSpec.rasterFile) {
          targetMode = "raster";
          setRenderMode("raster");
        } else if (
          targetMode === "raster" &&
          !flSpec.rasterFile &&
          flSpec.svgShowGroups.length > 0
        ) {
          targetMode = "svg";
          setRenderMode("svg");
        }
      }
    }

    if (locationTracker.autoCenter) {
      const targetRaster =
        targetMode === "raster"
          ? cal.rasterLayers.find(
              (r) =>
                r.file ===
                floorLayers.find((f) => f.nameEn === plottedPlayer.floorName)?.rasterFile,
            ) ?? activeRasterMeta
          : null;
      const pt = projectWorldXZToCanvas(
        playerLocation.x,
        playerLocation.z,
        targetMode,
        cal,
        targetRaster,
      );
      if (pt) {
        requestAnimationFrame(() => focusCanvasPoint(pt.x, pt.y, 2.4));
      }
    }
  }, [
    vpSize,
    mapKey,
    playerLocationNonce,
    playerLocation,
    plottedPlayer,
    cal,
    renderMode,
    floorLayers,
    activeRasterMeta,
    locationTracker.autoSwitchFloor,
    locationTracker.autoCenter,
    focusCanvasPoint,
  ]);

  const handleFocusPlayer = useCallback(() => {
    if (!plottedPlayer || !playerLocation || !cal) return;
    let targetMode = renderMode;
    const flSpec = floorLayers.find((f) => f.nameEn === plottedPlayer.floorName);
    if (flSpec) {
      setActiveFloorName(flSpec.nameEn);
      if (targetMode === "svg" && flSpec.svgShowGroups.length === 0 && flSpec.rasterFile) {
        targetMode = "raster";
        setRenderMode("raster");
      } else if (
        targetMode === "raster" &&
        !flSpec.rasterFile &&
        flSpec.svgShowGroups.length > 0
      ) {
        targetMode = "svg";
        setRenderMode("svg");
      }
    }
    const targetRaster =
      targetMode === "raster"
        ? cal.rasterLayers.find((r) => r.file === flSpec?.rasterFile) ?? activeRasterMeta
        : null;
    const pt = projectWorldXZToCanvas(
      playerLocation.x,
      playerLocation.z,
      targetMode,
      cal,
      targetRaster,
    );
    if (pt) {
      focusCanvasPoint(pt.x, pt.y, 2.4);
    }
  }, [plottedPlayer, playerLocation, cal, renderMode, floorLayers, activeRasterMeta, focusCanvasPoint]);

  // Mouse pan & cursor-centered wheel zoom
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    const nextZoom = clampZoom(zoom * factor);
    const ratio = nextZoom / zoom;
    setPan({
      x: mx - (mx - pan.x) * ratio,
      y: my - (my - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button === 1) {
      e.preventDefault();
      if (
        (e.target as HTMLElement).closest(
          ".custom-pin-anchor, .hud-panel, .hud-pill-btn, .marker-detail-card, .floor-btn, .provisional-banner, .map-statusbar, .measure-hud-card, .player-oob-banner",
        )
      ) {
        return;
      }
      placeCustomPinAtClientPoint(e.clientX, e.clientY);
      return;
    }
    if (e.button !== 0) return;
    if (
      (e.target as HTMLElement).closest(
        ".map-pin-anchor, .custom-pin-anchor, .player-pin-anchor, .player-oob-banner, .hud-panel, .hud-pill-btn, .marker-detail-card, .floor-btn, .provisional-banner, .map-statusbar, .measure-hud-card",
      )
    ) {
      return;
    }
    setDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    setPan({
      x: dragStartRef.current.panX + (e.clientX - dragStartRef.current.x),
      y: dragStartRef.current.panY + (e.clientY - dragStartRef.current.y),
    });
  };

  const handleMouseUp = () => {
    dragStartRef.current = null;
    setDragging(false);
  };

  const zoomStep = (factor: number) => {
    const vp = viewportRef.current;
    if (!vp) return;
    const rect = vp.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const nextZoom = clampZoom(zoom * factor);
    const ratio = nextZoom / zoom;
    setPan({
      x: cx - (cx - pan.x) * ratio,
      y: cy - (cy - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleZoomBuilding = (buildingId: string) => {
    const b = interiorSpec?.buildings.find((x) => x.id === buildingId);
    if (!b || !cal) return;
    const box = getBuildingCanvasBox(b, renderMode, cal, activeRasterMeta);
    if (box) {
      fitBoxToViewport(box.x, box.y, box.width, box.height, 44);
    }
    if (mapKey === "interchange" && b.id === "ultra-mall" && activeFloorName === "Ground Level") {
      setActiveFloorName("2nd Floor");
    }
  };

  // Screen-space viewBox computation (renders SVG & overlay polygons natively at 1:1 device resolution)
  const hasViewport = vpSize.width > 0 && vpSize.height > 0;
  const origVbX = cal?.svgViewBox?.x ?? 0;
  const origVbY = cal?.svgViewBox?.y ?? 0;
  const svgVbX = origVbX - pan.x / zoom;
  const svgVbY = origVbY - pan.y / zoom;
  const stageVbX = -pan.x / zoom;
  const stageVbY = -pan.y / zoom;
  const stageVbW = hasViewport ? vpSize.width / zoom : stageSize.width;
  const stageVbH = hasViewport ? vpSize.height / zoom : stageSize.height;

  const isOnScreen = (sx: number, sy: number) =>
    hasViewport &&
    sx >= -220 &&
    sx <= vpSize.width + 220 &&
    sy >= -120 &&
    sy <= vpSize.height + 120;

  const displayZoomPct = Math.max(1, Math.round((zoom / Math.max(0.01, fitZoom)) * 100));

  return (
    <div
      ref={viewportRef}
      className={`map-viewport ${dragging ? "dragging" : ""}`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      {svgFloorCss && <style>{svgFloorCss}</style>}

      {/* Native 1:1 Viewport Map Renderer (Zero CSS transform scale -> crystal-sharp vector & text!) */}
      {hasViewport && (
        <>
          {renderMode === "svg" && svgInner ? (
            <svg
              id={`tarkov-svg-stage-${mapKey}`}
              xmlns="http://www.w3.org/2000/svg"
              xmlnsXlink="http://www.w3.org/1999/xlink"
              className="viewport-svg-map"
              width={vpSize.width}
              height={vpSize.height}
              viewBox={`${svgVbX} ${svgVbY} ${stageVbW} ${stageVbH}`}
              preserveAspectRatio="none"
              dangerouslySetInnerHTML={{ __html: svgInner }}
            />
          ) : activeRasterMeta ? (
            <div className="viewport-raster-layer">
              {/* Local stitched base raster (always present as instant fallback underneath high-zoom tiles) */}
              {activeRasterMeta.isOverlay && baseRasterMeta && (
                <img
                  src={`/${baseRasterMeta.file}`}
                  alt=""
                  draggable={false}
                  style={{
                    position: "absolute",
                    left: pan.x,
                    top: pan.y,
                    width: stageSize.width * zoom,
                    height: stageSize.height * zoom,
                    opacity: 0.42,
                    filter: "brightness(0.75)",
                    maxWidth: "none",
                    pointerEvents: "none",
                  }}
                />
              )}
              <img
                src={`/${activeRasterMeta.file}`}
                alt={mapConfig.nameKo}
                draggable={false}
                style={{
                  position: "absolute",
                  left: pan.x,
                  top: pan.y,
                  width: stageSize.width * zoom,
                  height: stageSize.height * zoom,
                  maxWidth: "none",
                  pointerEvents: "none",
                }}
              />

              {/* Stream crisp high-zoom tiles (z=4..maxZoom) when zoomed in */}
              {highZoomTiles.base.map((tile) => (
                <img
                  key={`base-${tile.key}`}
                  src={tile.url}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                  style={{
                    position: "absolute",
                    left: tile.left,
                    top: tile.top,
                    width: tile.width,
                    height: tile.height,
                    opacity: activeRasterMeta.isOverlay ? 0.42 : 1,
                    filter: activeRasterMeta.isOverlay ? "brightness(0.75)" : undefined,
                    maxWidth: "none",
                    pointerEvents: "none",
                  }}
                />
              ))}
              {highZoomTiles.overlay.map((tile) => (
                <img
                  key={`ov-${tile.key}`}
                  src={tile.url}
                  alt=""
                  draggable={false}
                  onError={(e) => {
                    e.currentTarget.style.display = "none";
                  }}
                  style={{
                    position: "absolute",
                    left: tile.left,
                    top: tile.top,
                    width: tile.width,
                    height: tile.height,
                    maxWidth: "none",
                    pointerEvents: "none",
                  }}
                />
              ))}
            </div>
          ) : null}

          {/* Crisp Vector Polygon Overlays (Synced 1:1 via dynamic viewBox) */}
          <svg
            className="overlay-svg-layer"
            width={vpSize.width}
            height={vpSize.height}
            viewBox={`${stageVbX} ${stageVbY} ${stageVbW} ${stageVbH}`}
            preserveAspectRatio="none"
          >
            {plottedHazards.map((hz) => (
              <polygon
                key={hz.id}
                points={hz.pts}
                fill="rgba(239, 68, 68, 0.14)"
                stroke="#ef4444"
                strokeWidth={1.5}
                strokeDasharray="5 3"
                vectorEffect="non-scaling-stroke"
              />
            ))}

            {plottedExtracts.map((ex) => {
              const markerId = `ex:${ex.extract.id}`;
              return (
                ex.polygonPoints &&
                (hoveredExtractId === ex.extract.id ||
                  pinnedLabelIds.has(markerId) ||
                  (selectedDetail?.kind === "extract" &&
                    selectedDetail.markerId === markerId)) && (
                  <polygon
                    key={`ex-poly:${ex.extract.id}`}
                    points={ex.polygonPoints}
                    fill={
                      ex.extract.faction === "scav"
                        ? "rgba(251, 146, 60, 0.2)"
                        : ex.extract.faction === "shared"
                          ? "rgba(56, 189, 248, 0.2)"
                          : "rgba(34, 211, 166, 0.22)"
                    }
                    stroke={
                      ex.extract.faction === "scav"
                        ? "#fb923c"
                        : ex.extract.faction === "shared"
                          ? "#38bdf8"
                          : "#22d3a6"
                    }
                    strokeWidth={2}
                    vectorEffect="non-scaling-stroke"
                  />
                )
              );
            })}

            {plottedScavSpawns.map((sc) => {
              const markerId = sc.spawn.id;
              return (
                sc.polygonPoints &&
                (hoveredSpawnZoneId === markerId ||
                  pinnedLabelIds.has(markerId) ||
                  (selectedDetail?.kind === "scavSpawn" &&
                    selectedDetail.markerId === markerId)) && (
                  <polygon
                    key={`scav-poly:${markerId}`}
                    points={sc.polygonPoints}
                    fill="rgba(245, 158, 11, 0.14)"
                    stroke="#f59e0b"
                    strokeWidth={1.8}
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )
              );
            })}

            {plottedBossSpawns.map((bs) => {
              const markerId = bs.spawn.id;
              const palette = getBossPalette(bs.spawn.bosses[0]?.category ?? "boss");
              return (
                bs.polygonPoints &&
                (hoveredSpawnZoneId === markerId ||
                  pinnedLabelIds.has(markerId) ||
                  (selectedDetail?.kind === "bossSpawn" &&
                    selectedDetail.markerId === markerId)) && (
                  <polygon
                    key={`boss-poly:${markerId}`}
                    points={bs.polygonPoints}
                    fill="rgba(192, 132, 252, 0.18)"
                    stroke={palette.stroke}
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    vectorEffect="non-scaling-stroke"
                  />
                )
              );
            })}

            {plottedQuests.map(
              (q) =>
                q.polygonPoints && (
                  <polygon
                    key={`q-poly:${q.id}`}
                    points={q.polygonPoints}
                    fill={q.color}
                    fillOpacity={q.onCurrentFloor ? 0.18 : 0.05}
                    stroke={q.color}
                    strokeOpacity={q.onCurrentFloor ? 0.9 : 0.35}
                    strokeWidth={q.onCurrentFloor ? 2 : 1.2}
                    strokeDasharray={q.onCurrentFloor ? undefined : "4 4"}
                    vectorEffect="non-scaling-stroke"
                  />
                ),
            )}

            {plottedPlayerTrail.length > 1 && (
              <g className="player-trail-group">
                <polyline
                  points={plottedPlayerTrail
                    .map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`)
                    .join(" ")}
                  fill="none"
                  stroke="#38bdf8"
                  strokeOpacity={0.78}
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                  vectorEffect="non-scaling-stroke"
                />
                {plottedPlayerTrail.slice(0, -1).map((p, idx) => (
                  <circle
                    key={`trail:${idx}`}
                    cx={p.x}
                    cy={p.y}
                    r={3.5 / zoom}
                    fill="#0b0e12"
                    stroke="#38bdf8"
                    strokeWidth={1.6}
                    vectorEffect="non-scaling-stroke"
                  />
                ))}
              </g>
            )}

            {plottedPlayer &&
              plottedPlayer.inBounds &&
              playerPinMeasures.map((m) => (
                <g key={`p-link:${m.pin.id}`} className="measure-line-player">
                  <line
                    x1={plottedPlayer.cx}
                    y1={plottedPlayer.cy}
                    x2={m.cx}
                    y2={m.cy}
                    stroke="#0b0e12"
                    strokeOpacity={0.75}
                    strokeWidth={3.6}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1={plottedPlayer.cx}
                    y1={plottedPlayer.cy}
                    x2={m.cx}
                    y2={m.cy}
                    stroke="#38bdf8"
                    strokeOpacity={0.95}
                    strokeWidth={1.8}
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </g>
              ))}

            {pinPairMeasure && (
              <g className="measure-line-pin-pair">
                <line
                  x1={pinPairMeasure.p1.cx}
                  y1={pinPairMeasure.p1.cy}
                  x2={pinPairMeasure.p2.cx}
                  y2={pinPairMeasure.p2.cy}
                  stroke="#0b0e12"
                  strokeOpacity={0.85}
                  strokeWidth={4.2}
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
                <line
                  x1={pinPairMeasure.p1.cx}
                  y1={pinPairMeasure.p1.cy}
                  x2={pinPairMeasure.p2.cx}
                  y2={pinPairMeasure.p2.cy}
                  stroke="#22d3ee"
                  strokeOpacity={0.98}
                  strokeWidth={2.2}
                  strokeDasharray="7 4"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            )}
          </svg>

          {/* Pure 1:1 Screen-Space Markers & Text Labels (Zero transform scale -> 100% sharp text!) */}
          <div className="marker-dom-layer">
            {plottedLabels.map((lbl) => {
              const sx = lbl.cx * zoom + pan.x;
              const sy = lbl.cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              return (
                <div
                  key={lbl.id}
                  className="map-text-label"
                  style={{
                    left: sx,
                    top: sy,
                    transform:
                      lbl.rotation !== 0
                        ? `translate(-50%, -50%) rotate(${lbl.rotation}deg)`
                        : "translate(-50%, -50%)",
                  }}
                >
                  {lbl.text}
                </div>
              );
            })}

            {plottedPmcSpawns.map(({ spawn, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = spawn.id;
              const pinColor = "#38bdf8";
              const floorBadge = spawn.floor?.[0] ? getShortFloorBadge(spawn.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              // Keep PMC labels hidden unless explicitly clicked so 30-40 PMC pins stay clean
              const showLabel = isPinned;
              const handleSelect = () => {
                setPinnedLabelIds((prev) => {
                  if (prev.has(markerId)) return prev;
                  const next = new Set(prev);
                  next.add(markerId);
                  return next;
                });
                setSelectedDetail({ kind: "pmcSpawn", markerId, spawn });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 13 : 10,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <button
                    type="button"
                    className={`pin-marker-btn centered pmc-spawn ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`${spawn.labelKo}${spawn.nearbyLabel ? ` (${spawn.nearbyLabel})` : ""} · 포인트 ${spawn.pointCount}개`}
                  >
                    <PmcSpawnPinSvg stroke={pinColor} bg="#071e30" />
                    <span className="pin-head-content centered-head" style={{ color: pinColor }}>
                      <User size={10} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={spawn.nearbyLabel ? `${spawn.labelKo} (${spawn.nearbyLabel})` : spawn.labelKo}
                      borderColor={pinColor}
                      variantClass="pmc-spawn"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedScavSpawns.map(({ spawn, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = spawn.id;
              const pinColor = "#f59e0b";
              const floorBadge = spawn.floor?.[0] ? getShortFloorBadge(spawn.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                openPinLabel(markerId);
                setSelectedDetail({ kind: "scavSpawn", markerId, spawn });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 14 : 11,
                  }}
                  onMouseEnter={() => setHoveredSpawnZoneId(markerId)}
                  onMouseLeave={() =>
                    setHoveredSpawnZoneId((prev) => (prev === markerId ? null : prev))
                  }
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn scav-spawn ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`스캐브 주요 구역: ${spawn.nameKo} (${spawn.nameEn}) · ${spawn.pointCount}개 스폰`}
                  >
                    <ScavSpawnPinSvg stroke={pinColor} bg="#241706" />
                    <span className="pin-head-content scav-spawn-head" style={{ color: pinColor }}>
                      <Users size={11} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={spawn.nameKo}
                      borderColor={pinColor}
                      variantClass="scav-spawn"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedSniperScavSpawns.map(({ spawn, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = spawn.id;
              const pinColor = "#f43f5e";
              const floorBadge = spawn.floor?.[0] ? getShortFloorBadge(spawn.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                openPinLabel(markerId);
                setSelectedDetail({ kind: "sniperSpawn", markerId, spawn });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 19 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <button
                    type="button"
                    className={`pin-marker-btn centered sniper-spawn ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`저격 스캐브: ${spawn.labelKo} (${spawn.labelEn})`}
                  >
                    <SniperSpawnPinSvg stroke={pinColor} bg="#2a0912" />
                    <span className="pin-head-content centered-head" style={{ color: pinColor }}>
                      <Crosshair size={11} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={spawn.labelKo}
                      borderColor={pinColor}
                      variantClass="sniper-spawn"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedBossSpawns.map(({ spawn, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = spawn.id;
              const primaryBoss = spawn.bosses[0];
              const palette = getBossPalette(primaryBoss?.category ?? "boss");
              const floorBadge = spawn.floor?.[0] ? getShortFloorBadge(spawn.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const primaryChance = primaryBoss
                ? formatChancePct(getActiveBossChance(primaryBoss, isPveMode))
                : "";
              const labelText = primaryBoss
                ? `${primaryBoss.nameKo} ${primaryChance}${spawn.bosses.length > 1 ? ` +${spawn.bosses.length - 1}` : ""}`
                : spawn.locationNameKo;
              const handleSelect = () => {
                openPinLabel(markerId);
                setSelectedDetail({ kind: "bossSpawn", markerId, spawn });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 22 : 13,
                  }}
                  onMouseEnter={() => setHoveredSpawnZoneId(markerId)}
                  onMouseLeave={() =>
                    setHoveredSpawnZoneId((prev) => (prev === markerId ? null : prev))
                  }
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: palette.stroke }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: palette.stroke }} />
                  <button
                    type="button"
                    className={`pin-marker-btn boss-spawn ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`${spawn.locationNameKo} · ${spawn.bosses.map((b) => `${b.nameKo} (${formatChancePct(getActiveBossChance(b, isPveMode))})`).join(", ")}`}
                  >
                    <BossSpawnPinSvg stroke={palette.stroke} bg={palette.bg} />
                    <span className="pin-head-content boss-spawn-head" style={{ color: palette.stroke }}>
                      <Skull size={13} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={labelText}
                      borderColor={palette.stroke}
                      variantClass="boss-spawn"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedExtracts.map(({ extract, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = `ex:${extract.id}`;
              const cls =
                extract.faction === "pmc"
                  ? "pmc"
                  : extract.faction === "shared"
                    ? "shared"
                    : "scav";
              const pinColor =
                cls === "pmc" ? "#22d3a6" : cls === "shared" ? "#38bdf8" : "#fb923c";
              const pinBg =
                cls === "pmc" ? "#071e1a" : cls === "shared" ? "#081c2c" : "#241208";
              const label =
                extract.nameKo && extract.nameKo !== extract.nameEn
                  ? extract.nameKo
                  : extract.nameEn;
              const floorBadge = extract.floor?.[0]
                ? getShortFloorBadge(extract.floor[0])
                : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                openPinLabel(markerId);
                setSelectedDetail({ kind: "extract", markerId, extract });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 18 : 12,
                  }}
                  onMouseEnter={() => setHoveredExtractId(extract.id)}
                  onMouseLeave={() =>
                    setHoveredExtractId((prev) => (prev === extract.id ? null : prev))
                  }
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn ${cls} ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`${extract.nameKo} (${extract.nameEn}) · ${extract.faction.toUpperCase()}`}
                  >
                    <ExtractPinSvg stroke={pinColor} bg={pinBg} />
                    <span className="pin-head-content extract-head" style={{ color: pinColor }}>
                      <LogOut size={12} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={label}
                      borderColor={pinColor}
                      variantClass={cls}
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedTransits.map(({ transit, cx, cy }, idx) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = `tr:${transit.id ?? idx}`;
              const pinColor = "#f87171";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                openPinLabel(markerId);
                setSelectedDetail({ kind: "transit", markerId, transit });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : 16,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn transit ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={transit.descriptionKo}
                  >
                    <TransitPinSvg stroke={pinColor} bg="#260c0f" />
                    <span className="pin-head-content transit-head" style={{ color: pinColor }}>
                      <ArrowRightLeft size={11} />
                    </span>
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={transit.descriptionKo}
                      borderColor={pinColor}
                      variantClass="transit"
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedBtrStops.map(({ stop, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = stop.id;
              const pinColor = "#a3e635";
              const floorBadge = stop.floor?.[0] ? getShortFloorBadge(stop.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                if (isSelected || (!overlays.pinLabels && isPinned && selectedDetail === null)) {
                  closePinLabel(markerId);
                  return;
                }
                openPinLabel(markerId);
                setSelectedDetail({ kind: "btrStop", markerId, stop });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 21 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn btr-stop ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`BTR 정류장 #${stop.stopNumber}: ${stop.nameKo} (${stop.nameEn})`}
                  >
                    <BtrStopPinSvg stroke={pinColor} bg="#18240c" />
                    <span className="pin-head-content btr-stop-head" style={{ color: pinColor }}>
                      <BusFront size={11} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={`BTR · ${stop.nameKo}`}
                      borderColor={pinColor}
                      variantClass="btr-stop"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedSwitches.map(({ sw, cx, cy, onCurrentFloor, linkedExtracts }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const markerId = `switch:${sw.id}`;
              const pinColor = "#facc15";
              const floorBadge = sw.floor?.[0] ? getShortFloorBadge(sw.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === markerId;
              const isPinned = pinnedLabelIds.has(markerId);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                if (isSelected || (!overlays.pinLabels && isPinned && selectedDetail === null)) {
                  closePinLabel(markerId);
                  return;
                }
                openPinLabel(markerId);
                setSelectedDetail({ kind: "switch", markerId, sw, linkedExtracts });
              };

              return (
                <div
                  key={markerId}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 20 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn power-switch ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`전력 스위치: ${sw.nameKo || sw.nameEn}`}
                  >
                    <SwitchPinSvg stroke={pinColor} bg="#261f09" />
                    <span className="pin-head-content power-switch-head" style={{ color: pinColor }}>
                      <Zap size={11} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={markerId}
                      label={`전력 · ${sw.nameKo || sw.nameEn}`}
                      borderColor={pinColor}
                      variantClass="power-switch"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedLocks.map(({ id, lock, cx, cy, onCurrentFloor }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const pinColor = "#d9a441";
              const floorBadge = lock.floor?.[0] ? getShortFloorBadge(lock.floor[0]) : "";
              const isSelected = selectedDetail?.markerId === id;
              const isPinned = pinnedLabelIds.has(id);
              const showLabel = overlays.pinLabels || isPinned;
              const label = lock.keyShortNameKo || lock.keyShortNameEn || lock.keyNameKo;
              const handleSelect = () => {
                openPinLabel(id);
                setSelectedDetail({
                  kind: "lock",
                  markerId: id,
                  titleKo: lock.keyNameKo,
                  titleEn: lock.keyNameEn,
                  lockType: lock.lockType,
                  needsPower: lock.needsPower,
                  floors: lock.floor,
                  iconLink: lock.keyIconLink,
                });
              };

              return (
                <div
                  key={id}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : onCurrentFloor ? 15 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn lock ${onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`${lock.keyNameKo} (${lock.keyNameEn})`}
                  >
                    <LockPinSvg stroke={pinColor} bg="#1c160a" />
                    <span className="pin-head-content lock-head" style={{ color: pinColor }}>
                      <KeyRound size={10} />
                    </span>
                    {!onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={id}
                      label={label}
                      borderColor={pinColor}
                      variantClass="lock"
                      offFloor={!onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {activeQuestLockPins.map((qp) => {
              const baseSx = qp.cx * zoom + pan.x;
              const baseSy = qp.cy * zoom + pan.y;
              if (!isOnScreen(baseSx, baseSy)) return null;
              const collidesWithQuest = plottedQuests.some((q) => {
                const qx = q.cx * zoom + pan.x;
                const qy = q.cy * zoom + pan.y;
                return Math.hypot(baseSx - qx, baseSy - qy) < 10;
              });
              const sx = collidesWithQuest ? baseSx + 15 : baseSx;
              const sy = baseSy;
              const pinColor = "#f0c46c";
              const floorBadge = qp.lock.floor?.[0]
                ? getShortFloorBadge(qp.lock.floor[0])
                : "";
              const isSelected = selectedDetail?.markerId === qp.id;
              const isPinned = pinnedLabelIds.has(qp.id);
              const showLabel = overlays.pinLabels || isPinned;
              const handleSelect = () => {
                openPinLabel(qp.id);
                setSelectedDetail({
                  kind: "lock",
                  markerId: qp.id,
                  titleKo: qp.keyNameKo,
                  titleEn: qp.keyNameEn,
                  lockType: qp.lock.lockType,
                  needsPower: qp.lock.needsPower,
                  floors: qp.lock.floor,
                  iconLink: qp.iconLink,
                  taskNameKo: qp.taskNameKo,
                });
              };

              return (
                <div
                  key={qp.id}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : qp.onCurrentFloor ? 22 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: pinColor }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: pinColor }} />
                  <button
                    type="button"
                    className={`pin-marker-btn lock quest-lock ${qp.onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`필요 열쇠: ${qp.keyNameKo} (${qp.taskNameKo})`}
                  >
                    <LockPinSvg stroke="#facc15" bg="#2e2208" accent />
                    <span className="pin-head-content lock-head" style={{ color: "#fef08a" }}>
                      <KeyRound size={10} color="#fef08a" />
                    </span>
                    {!qp.onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={qp.id}
                      label={qp.shortName}
                      borderColor={pinColor}
                      variantClass="lock"
                      offFloor={!qp.onCurrentFloor}
                      floorBadge={floorBadge}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedQuests.map((q) => {
              const sx = q.cx * zoom + pan.x;
              const sy = q.cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const isSelected = selectedDetail?.markerId === q.id;
              const isPinned = pinnedLabelIds.has(q.id);
              const showLabel = overlays.pinLabels || isPinned;
              const isItem = q.coord.kind === "questItemSpawn";
              const floorBadge = q.coord.floor?.[0]
                ? getShortFloorBadge(q.coord.floor[0])
                : "";
              const handleSelect = () => {
                if (isSelected || (!overlays.pinLabels && isPinned && selectedDetail === null)) {
                  closePinLabel(q.id);
                  onSelectFocusedTask(null);
                  return;
                }
                if (!q.onCurrentFloor && q.coord.floor?.[0]) {
                  const flSpec = floorLayers.find((f) => f.nameEn === q.coord.floor[0]);
                  if (flSpec) handleSelectFloor(flSpec);
                }
                openPinLabel(q.id);
                onSelectFocusedTask(q.task.id);
                setSelectedDetail({
                  kind: "quest",
                  markerId: q.id,
                  task: q.task,
                  objective: q.objective,
                  coord: q.coord,
                  color: q.color,
                  questNum: q.questNum,
                });
              };

              return (
                <div
                  key={q.id}
                  className="map-pin-anchor"
                  style={{
                    left: sx,
                    top: sy,
                    zIndex: isSelected ? 40 : isPinned ? 34 : q.onCurrentFloor ? 25 : 12,
                  }}
                >
                  {isSelected && (
                    <span className="pin-pulse-ring" style={{ borderColor: q.color }} />
                  )}
                  <span className="pin-exact-dot" style={{ background: q.color }} />
                  <button
                    type="button"
                    className={`pin-marker-btn quest ${q.onCurrentFloor ? "" : "off-floor"} ${isSelected || isPinned ? "is-active" : ""}`}
                    onClick={handleSelect}
                    title={`${q.task.nameKo}: ${q.objective.descriptionKo}`}
                  >
                    <TeardropPinSvg width={28} height={36} fill={q.color} />
                    <span className="pin-head-content" style={{ color: q.color }}>
                      {q.questNum}
                    </span>
                    {isItem && (
                      <span className="pin-corner-badge" style={{ borderColor: q.color }}>
                        <Package size={9} />
                      </span>
                    )}
                    {!q.onCurrentFloor && floorBadge && (
                      <span className="pin-floor-tag">{floorBadge}</span>
                    )}
                  </button>

                  {showLabel && (
                    <PinFloatingLabel
                      markerId={q.id}
                      label={q.task.nameKo}
                      borderColor={q.color}
                      variantClass="quest"
                      offFloor={!q.onCurrentFloor}
                      floorBadge={floorBadge}
                      questBadge={{ num: q.questNum, color: q.color }}
                      showClose={!overlays.pinLabels && isPinned}
                      onSelect={handleSelect}
                      onClose={closePinLabel}
                    />
                  )}
                </div>
              );
            })}

            {plottedPlayer &&
              plottedPlayer.inBounds &&
              (() => {
                const sx = plottedPlayer.cx * zoom + pan.x;
                const sy = plottedPlayer.cy * zoom + pan.y;
                if (!isOnScreen(sx, sy)) return null;
                const compass =
                  plottedPlayer.mapHeadingDeg != null
                    ? getCompassLabel(plottedPlayer.mapHeadingDeg)
                    : null;

                return (
                  <div
                    className={`player-pin-anchor ${plottedPlayer.onCurrentFloor ? "" : "off-floor"}`}
                    style={{ left: sx, top: sy, zIndex: 50 }}
                  >
                    <span className="player-radar-ring" />

                    {plottedPlayer.mapHeadingDeg != null ? (
                      <div
                        className="player-heading-rotator"
                        style={{
                          transform: `translate(-50%, -50%) rotate(${plottedPlayer.mapHeadingDeg}deg)`,
                        }}
                      >
                        <svg
                          width={116}
                          height={116}
                          viewBox="0 0 116 116"
                          fill="none"
                          aria-hidden="true"
                          style={{ display: "block" }}
                        >
                          <defs>
                            <radialGradient id="playerFovGrad" cx="50%" cy="50%" r="50%">
                              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.48" />
                              <stop offset="65%" stopColor="#38bdf8" stopOpacity="0.16" />
                              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.02" />
                            </radialGradient>
                          </defs>
                          <path
                            d="M 58 58 L 27.8 13.2 A 54 54 0 0 1 88.2 13.2 Z"
                            fill="url(#playerFovGrad)"
                          />
                          <path
                            d="M 58 42 L 67.5 66.5 L 58 61.5 L 48.5 66.5 Z"
                            fill="#38bdf8"
                            stroke="#ffffff"
                            strokeWidth="2.2"
                            strokeLinejoin="round"
                          />
                          <circle cx="58" cy="58" r="2.6" fill="#ffffff" />
                        </svg>
                      </div>
                    ) : (
                      <span className="player-center-dot" />
                    )}

                    <button
                      type="button"
                      className="player-hit-btn"
                      onClick={handleFocusPlayer}
                      title={`내 위치 · ${plottedPlayer.floorLabelKo}${
                        plottedPlayer.mapHeadingDeg != null
                          ? ` · ${Math.round(plottedPlayer.mapHeadingDeg)}° ${compass}`
                          : ""
                      }`}
                      aria-label="내 위치로 이동"
                    />

                    <div className="player-floating-badge">
                      <button
                        type="button"
                        className="player-badge-main"
                        onClick={handleFocusPlayer}
                      >
                        <span className="player-badge-dot" />
                        <span>내 위치</span>
                        <span className="player-badge-meta">
                          {plottedPlayer.floorLabelKo}
                          {compass ? ` · ${compass}` : ""}
                        </span>
                      </button>
                      <button
                        type="button"
                        className="pin-label-close"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClearPlayerLocation();
                        }}
                        title="내 위치 표시 지우기"
                        aria-label="내 위치 표시 지우기"
                      >
                        <X size={11} />
                      </button>
                    </div>
                  </div>
                );
              })()}

            {plottedPlayer &&
              plottedPlayer.inBounds &&
              playerPinMeasures.map((m) => {
                const s1x = plottedPlayer.cx * zoom + pan.x;
                const s1y = plottedPlayer.cy * zoom + pan.y;
                const s2x = m.cx * zoom + pan.x;
                const s2y = m.cy * zoom + pan.y;
                const segPx = Math.hypot(s2x - s1x, s2y - s1y);
                const mx = (s1x + s2x) / 2;
                const my = (s1y + s2y) / 2;
                if (segPx < 36 || !isOnScreen(mx, my)) return null;
                return (
                  <div
                    key={`p-mid:${m.pin.id}`}
                    className="measure-mid-badge player-link"
                    style={{ left: mx, top: my, zIndex: 47 }}
                  >
                    내 위치↔P{m.pin.slot} · {formatDistanceMeters(m.distanceM)}
                  </div>
                );
              })}

            {pinPairMeasure &&
              (() => {
                const s1x = pinPairMeasure.p1.cx * zoom + pan.x;
                const s1y = pinPairMeasure.p1.cy * zoom + pan.y;
                const s2x = pinPairMeasure.p2.cx * zoom + pan.x;
                const s2y = pinPairMeasure.p2.cy * zoom + pan.y;
                const segPx = Math.hypot(s2x - s1x, s2y - s1y);
                const mx = (s1x + s2x) / 2;
                const my = (s1y + s2y) / 2;
                if (segPx < 28 || !isOnScreen(mx, my)) return null;
                return (
                  <div
                    className="measure-mid-badge pin-pair"
                    style={{ left: mx, top: my, zIndex: 47 }}
                  >
                    P1↔P2 · {formatDistanceMeters(pinPairMeasure.distanceM)}
                  </div>
                );
              })()}

            {plottedCustomPins.map(({ pin, cx, cy }) => {
              const sx = cx * zoom + pan.x;
              const sy = cy * zoom + pan.y;
              if (!isOnScreen(sx, sy)) return null;
              const color = pin.slot === 1 ? "#22d3ee" : "#f472b6";
              const bg = pin.slot === 1 ? "#07222c" : "#2b0b1d";
              const handlePinMiddleDown = (e: React.MouseEvent) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                  removeCustomPin(pin.id);
                }
              };
              const handlePinAuxClick = (e: React.MouseEvent) => {
                if (e.button === 1) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              };
              return (
                <div
                  key={pin.id}
                  className="custom-pin-anchor"
                  data-pin-slot={pin.slot}
                  style={{ left: sx, top: sy, zIndex: 52 }}
                  onMouseDown={handlePinMiddleDown}
                  onAuxClick={handlePinAuxClick}
                >
                  <button
                    type="button"
                    className="custom-pin-btn"
                    onClick={() => focusCanvasPoint(cx, cy, 2.2)}
                    onMouseDown={handlePinMiddleDown}
                    onAuxClick={handlePinAuxClick}
                    title={`핀 ${pin.slot} · 휠클릭으로 제거`}
                    aria-label={`측정 핀 ${pin.slot}`}
                  >
                    <CustomMeasurePinSvg stroke={color} bg={bg} />
                    <span className="custom-pin-num" style={{ color }}>
                      {pin.slot}
                    </span>
                  </button>
                  <div
                    className="custom-pin-tag"
                    style={{ borderColor: color, color }}
                    onMouseDown={handlePinMiddleDown}
                    onAuxClick={handlePinAuxClick}
                    onClick={() => focusCanvasPoint(cx, cy, 2.2)}
                    title={`핀 ${pin.slot} · 휠클릭으로 제거`}
                  >
                    P{pin.slot}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Top HUD Bar */}
      <div className="viewport-top-bar">
        <div className="floating-top-left">
          <button
            type="button"
            className="hud-pill-btn"
            onClick={onToggleSidebar}
            title={sidebarOpen ? "사이드바 닫기" : "사이드바 열기"}
          >
            {sidebarOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
            <span>퀘스트 패널</span>
          </button>

          {canSvg && canRaster && (
            <div className="hud-panel mode-switch" role="group" aria-label="지도 렌더 모드">
              <button
                type="button"
                className={`mode-switch-btn ${renderMode === "svg" ? "active" : ""}`}
                onClick={() => handleSwitchMode("svg")}
              >
                SVG 벡터
              </button>
              <button
                type="button"
                className={`mode-switch-btn ${renderMode === "raster" ? "active" : ""}`}
                onClick={() => handleSwitchMode("raster")}
              >
                래스터 (상세/0.16)
              </button>
            </div>
          )}
        </div>

        {interiorSpec && (interiorSpec.buildings.length > 0 || interiorSpec.referenceMaps.length > 0) && (
          <div className="floating-top-center">
            {interiorSpec.buildings.map((b) => (
              <button
                key={b.id}
                type="button"
                className="hud-pill-btn"
                onClick={() => handleZoomBuilding(b.id)}
                title={b.descriptionKo}
              >
                <ZoomIn size={12} color="var(--accent-bright)" />
                <span>{b.nameKo.split("(")[0].trim()}</span>
              </button>
            ))}
            {interiorSpec.referenceMaps.length > 0 && (
              <button
                type="button"
                className="hud-pill-btn accent"
                onClick={() => onOpenCutawayModal()}
              >
                <Building2 size={13} />
                <span>건물 내부 단면도</span>
              </button>
            )}
          </div>
        )}

        <div className="floating-top-right">
          <div className="floating-top-right-row">
            {!overlays.pinLabels && pinnedLabelIds.size > 0 && (
              <button
                type="button"
                className="hud-pill-btn"
                onClick={clearPinnedLabels}
                title="클릭해서 열어둔 라벨 모두 닫기"
              >
                <X size={13} />
                <span>열린 라벨 닫기 ({pinnedLabelIds.size})</span>
              </button>
            )}

            <button
              type="button"
              className={`hud-pill-btn ${overlays.pinLabels ? "accent" : ""}`}
              onClick={() => handleTogglePinLabels(!overlays.pinLabels)}
              aria-pressed={overlays.pinLabels}
              title={
                overlays.pinLabels
                  ? "핀 주변 텍스트 라벨 항상 표시 중 (클릭 시 핀만 표시)"
                  : "핀만 표시 중 · 핀 클릭 시 라벨 고정 (클릭 시 항상 표시)"
              }
            >
              <Tag size={13} />
              <span>{overlays.pinLabels ? "라벨 항상 표시" : "핀만 표시"}</span>
            </button>

            <button
              type="button"
              className={`hud-pill-btn ${overlayPanelOpen || activeSpawnLayerCount > 0 ? "accent" : ""}`}
              onClick={() => setOverlayPanelOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} />
              <span>
                표시 레이어
                {activeSpawnLayerCount > 0 ? ` · 스폰 ${activeSpawnLayerCount}` : ""}
              </span>
            </button>
          </div>

          {overlayPanelOpen && (
            <div className="hud-panel overlay-menu" style={{ position: "absolute", top: "calc(100% + 6px)", right: 0 }}>
              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#94a3b8" }} />
                  핀 텍스트 라벨 항상 표시
                </span>
                <input
                  type="checkbox"
                  checked={overlays.pinLabels}
                  onChange={(e) => handleTogglePinLabels(e.target.checked)}
                />
              </label>

              <div className="overlay-divider" />

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--accent)" }} />
                  활성 퀘스트 위치
                </span>
                <input
                  type="checkbox"
                  checked={overlays.quests}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, quests: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--pmc)" }} />
                  PMC 탈출구 (공용 포함)
                </span>
                <input
                  type="checkbox"
                  checked={overlays.pmcExtracts}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, pmcExtracts: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#e2e8f0" }} />
                  지도 내 구역 · 매장 라벨
                </span>
                <input
                  type="checkbox"
                  checked={overlays.labels}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, labels: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--scav)" }} />
                  Scav 탈출구
                </span>
                <input
                  type="checkbox"
                  checked={overlays.scavExtracts}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, scavExtracts: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--transit)" }} />
                  맵 이동 (Transit)
                </span>
                <input
                  type="checkbox"
                  checked={overlays.transits}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, transits: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#a3e635" }} />
                  <span>BTR 정류장</span>
                  <span className="overlay-count-badge">{mapPoi?.btrStops?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.btrStops}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, btrStops: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#facc15" }} />
                  <span>전력 스위치</span>
                  <span className="overlay-count-badge">{mapPoi?.switches?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.switches}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, switches: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--accent-bright)" }} />
                  전체 열쇠 잠금 문
                </span>
                <input
                  type="checkbox"
                  checked={overlays.locks}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, locks: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "var(--danger)" }} />
                  지뢰 · 저격 위험구역
                </span>
                <input
                  type="checkbox"
                  checked={overlays.hazards}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, hazards: e.target.checked })
                  }
                />
              </label>

              <div className="overlay-divider" />
              <div className="overlay-section-title">스폰 위치</div>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#38bdf8" }} />
                  <span>PMC 스폰 위치</span>
                  <span className="overlay-count-badge">{mapPoi?.pmcSpawns?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.pmcSpawns}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, pmcSpawns: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#f59e0b" }} />
                  <span>스캐브 주요 스폰</span>
                  <span className="overlay-count-badge">{mapPoi?.scavSpawns?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.scavSpawns}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, scavSpawns: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#f43f5e" }} />
                  <span>저격 스캐브 스폰</span>
                  <span className="overlay-count-badge">{mapPoi?.sniperScavSpawns?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.sniperScavSpawns}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, sniperScavSpawns: e.target.checked })
                  }
                />
              </label>

              <label className="overlay-check">
                <span className="overlay-check-left">
                  <span className="overlay-swatch" style={{ background: "#c084fc" }} />
                  <span>보스 스폰 위치</span>
                  <span className="overlay-count-badge">{mapPoi?.bossSpawns?.length ?? 0}</span>
                </span>
                <input
                  type="checkbox"
                  checked={overlays.bossSpawns}
                  onChange={(e) =>
                    onUpdateOverlays({ ...overlays, bossSpawns: e.target.checked })
                  }
                />
              </label>
            </div>
          )}
        </div>
      </div>

      {/* Icebreaker Provisional Calibration Warning */}
      {mapKey === "icebreaker" && (
        <div className="provisional-banner">
          <AlertTriangle size={15} />
          <span>
            쇄빙선(Icebreaker)은 신규 맵으로 업스트림 좌표 보정이 임시 상태입니다. 갑판 위치는 내부 단면도에서도 함께 확인하세요.
          </span>
          {interiorSpec?.referenceMaps?.length ? (
            <button
              type="button"
              className="text-btn"
              style={{ borderColor: "var(--accent)", color: "var(--accent-bright)" }}
              onClick={() => onOpenCutawayModal()}
            >
              14갑판 단면도 열기
            </button>
          ) : null}
        </div>
      )}

      {/* Out-of-bounds screenshot coordinate notice */}
      {playerLocation && plottedPlayer && !plottedPlayer.inBounds && (
        <div
          className="provisional-banner player-oob-banner"
          style={mapKey === "icebreaker" ? { top: 98 } : undefined}
        >
          <AlertTriangle size={15} />
          <span>
            최근 스크린샷 좌표(X {playerLocation.x.toFixed(1)}, Z {playerLocation.z.toFixed(1)})가{" "}
            {mapConfig.nameKo} 범위 밖입니다. 인게임 맵과 같은 맵이 열려 있는지 확인하세요.
          </span>
          <button
            type="button"
            className="text-btn"
            onClick={onOpenSettings}
          >
            설정 열기
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={onClearPlayerLocation}
          >
            지우기
          </button>
        </div>
      )}

      {/* Floating Rangefinder Measurement HUD */}
      {customPins.length > 0 && (
        <div className="hud-panel measure-hud-card" role="region" aria-label="거리 측정">
          <div className="measure-hud-head">
            <span className="measure-hud-title">
              <Ruler size={13} />
              <span>거리 측정 ({customPins.length}/2)</span>
            </span>
            <button type="button" className="measure-clear-btn" onClick={clearCustomPins}>
              모두 제거
            </button>
          </div>

          {pinPairMeasure && (
            <div className="measure-hud-row pin-pair">
              <span className="measure-row-label">P1 ↔ P2</span>
              <span className="measure-row-val">
                {formatDistanceMeters(pinPairMeasure.distanceM, true)}
              </span>
              <span className="measure-row-bearing">
                {getCompassLabel(pinPairMeasure.bearingDeg)} {Math.round(pinPairMeasure.bearingDeg)}°
              </span>
            </div>
          )}

          <div className="measure-hud-section">
            {playerPinMeasures.length > 0 ? (
              playerPinMeasures.map((m) => (
                <div key={`hud-p:${m.pin.id}`} className="measure-hud-row player-link">
                  <span className="measure-row-label">내 위치 ↔ P{m.pin.slot}</span>
                  <span className="measure-row-val">
                    {formatDistanceMeters(m.distanceM, true)}
                  </span>
                  <span className="measure-row-bearing">
                    {getCompassLabel(m.bearingDeg)} {Math.round(m.bearingDeg)}°
                  </span>
                </div>
              ))
            ) : playerLocation && plottedPlayer && !plottedPlayer.inBounds ? (
              <div className="measure-hud-note">내 위치가 현재 맵 범위 밖입니다</div>
            ) : (
              <div className="measure-hud-note-row">
                <span className="measure-hud-note">
                  스크린샷 위치 감지 시 내 위치 거리 자동 표시
                </span>
                <button type="button" className="measure-settings-btn" onClick={onOpenSettings}>
                  위치 설정
                </button>
              </div>
            )}
          </div>

          <div className="measure-chip-row">
            {plottedCustomPins.map(({ pin, cx, cy }) => {
              const color = pin.slot === 1 ? "#22d3ee" : "#f472b6";
              return (
                <div key={`chip:${pin.id}`} className="measure-pin-chip" style={{ borderColor: color }}>
                  <button
                    type="button"
                    className="measure-chip-focus"
                    style={{ color }}
                    onClick={() => focusCanvasPoint(cx, cy, 2.2)}
                    title={`핀 ${pin.slot}로 이동`}
                  >
                    <span className="measure-chip-dot" style={{ background: color }} />
                    <span>P{pin.slot}</span>
                  </button>
                  <button
                    type="button"
                    className="measure-chip-remove"
                    onClick={() => removeCustomPin(pin.id)}
                    title={`핀 ${pin.slot} 제거`}
                    aria-label={`핀 ${pin.slot} 제거`}
                  >
                    <X size={11} />
                  </button>
                </div>
              );
            })}
          </div>

          <div className={`measure-hud-hint ${pinLimitFlash ? "is-limit" : ""}`}>
            {pinLimitFlash
              ? "최대 2개까지 생성 가능 · 기존 핀을 휠클릭해 제거하세요"
              : "맵 휠클릭: 핀 생성 · 핀 휠클릭: 제거"}
          </div>
        </div>
      )}

      {/* Bottom-Left: Floor Switcher */}
      {floorLayers.length > 1 && (
        <div className="floating-bottom-left" aria-label="층 선택">
          <div
            style={{
              fontSize: 10,
              fontWeight: 800,
              color: "var(--text-2)",
              display: "flex",
              alignItems: "center",
              gap: 4,
              paddingLeft: 4,
            }}
          >
            <Layers size={11} /> 층 선택
          </div>
          {[...floorLayers].reverse().map((fl) => {
            const activeCnt = activeQuestFloorCounts[fl.nameEn] ?? 0;
            const isSelected = fl.nameEn === activeFloorName;
            return (
              <button
                key={fl.id}
                type="button"
                className={`floor-btn ${isSelected ? "active" : ""}`}
                onClick={() => handleSelectFloor(fl)}
              >
                <span>{fl.nameKo}</span>
                {activeCnt > 0 && <span className="floor-quest-count">{activeCnt}</span>}
              </button>
            );
          })}
        </div>
      )}

      {/* Bottom-Right: Quick Player Recenter & Zoom Controls */}
      <div className="floating-bottom-right">
        {plottedPlayer && plottedPlayer.inBounds && (
          <button
            type="button"
            className="hud-pill-btn player-recenter-btn"
            onClick={handleFocusPlayer}
            title="내 위치와 층수로 즉시 이동"
          >
            <Navigation size={13} />
            <span>내 위치 · {plottedPlayer.floorLabelKo}</span>
          </button>
        )}
        <span className="hud-panel" style={{ padding: "6px 10px", fontSize: 12, fontWeight: 700 }}>
          {displayZoomPct}%
        </span>
        <button type="button" className="hud-pill-btn" onClick={() => zoomStep(1.3)} title="확대">
          <ZoomIn size={15} />
        </button>
        <button type="button" className="hud-pill-btn" onClick={() => zoomStep(1 / 1.3)} title="축소">
          <ZoomOut size={15} />
        </button>
        <button
          type="button"
          className="hud-pill-btn"
          onClick={() => fitBoxToViewport(0, 0, stageSize.width, stageSize.height, 36)}
          title="전체 맵 보기"
        >
          <Maximize2 size={14} />
          <span>전체보기</span>
        </button>
      </div>

      {/* Roaming Boss Notice (e.g. Partisan with no fixed spawn zone) */}
      {overlays.bossSpawns && (mapPoi?.roamingBosses?.length ?? 0) > 0 && (
        <div className="hud-panel roaming-boss-banner">
          <Skull size={14} color="#c084fc" />
          <div className="roaming-boss-text">
            <strong>배회 보스 (고정 스폰 구역 없음):</strong>{" "}
            {mapPoi!.roamingBosses!
              .map(
                (rb) =>
                  `${rb.nameKo} (PVP ${formatChancePct(rb.spawnChanceRegular)} / PVE ${formatChancePct(rb.spawnChancePve)})`,
              )
              .join(", ")}
          </div>
        </div>
      )}

      {/* Selected Marker Detail Card */}
      {selectedDetail && (
        <div
          className="hud-panel marker-detail-card"
          style={
            selectedDetail.kind === "quest"
              ? { borderLeft: `3px solid ${selectedDetail.color}` }
              : selectedDetail.kind === "extract"
                ? {
                    borderLeft: `3px solid ${
                      selectedDetail.extract.faction === "pmc"
                        ? "var(--pmc)"
                        : selectedDetail.extract.faction === "scav"
                          ? "var(--scav)"
                          : "var(--shared)"
                    }`,
                  }
                : selectedDetail.kind === "btrStop"
                  ? { borderLeft: "3px solid #a3e635" }
                  : selectedDetail.kind === "switch"
                    ? { borderLeft: "3px solid #facc15" }
                    : undefined
          }
        >
          <div className="marker-detail-head">
            <div>
              {selectedDetail.kind === "quest" && (
                <>
                  <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <span
                      className="quest-badge-num"
                      style={{ background: selectedDetail.color }}
                    >
                      #{selectedDetail.questNum}
                    </span>
                    <strong style={{ fontSize: 14 }}>{selectedDetail.task.nameKo}</strong>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.task.traderNameKo}
                    {selectedDetail.task.nameKo !== selectedDetail.task.nameEn
                      ? ` · ${selectedDetail.task.nameEn}`
                      : ""}{" "}
                    · 층: {selectedDetail.coord.floor.join(", ")}
                  </div>
                </>
              )}

              {selectedDetail.kind === "extract" && (
                <>
                  <strong style={{ fontSize: 14, color: "var(--pmc)" }}>
                    탈출구: {selectedDetail.extract.nameKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.extract.nameEn} · 진영:{" "}
                    {selectedDetail.extract.faction.toUpperCase()} · 층:{" "}
                    {selectedDetail.extract.floor.join(", ")}
                  </div>
                </>
              )}

              {selectedDetail.kind === "transit" && (
                <>
                  <strong style={{ fontSize: 14, color: "var(--transit)" }}>
                    맵 이동: {selectedDetail.transit.descriptionKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.transit.descriptionEn} · 층:{" "}
                    {selectedDetail.transit.floor.join(", ")}
                  </div>
                </>
              )}

              {selectedDetail.kind === "btrStop" && (
                <>
                  <strong style={{ fontSize: 14, color: "#bef264" }}>
                    BTR 정류장: {selectedDetail.stop.nameKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.stop.nameEn} · 정류장 #{selectedDetail.stop.stopNumber} · 층:{" "}
                    {selectedDetail.stop.floor.join(", ")}
                    {selectedDetail.stop.btrOnlyAccess ? " · BTR 전용 진입" : ""}
                  </div>
                </>
              )}

              {selectedDetail.kind === "switch" && (
                <>
                  <strong style={{ fontSize: 14, color: "#fde047" }}>
                    전력 스위치: {selectedDetail.sw.nameKo || selectedDetail.sw.nameEn}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.sw.nameEn} · 층:{" "}
                    {(selectedDetail.sw.floor?.length
                      ? selectedDetail.sw.floor
                      : ["Ground Level"]
                    ).join(", ")}
                  </div>
                </>
              )}

              {selectedDetail.kind === "lock" && (
                <>
                  <strong style={{ fontSize: 14, color: "var(--accent-bright)" }}>
                    열쇠 문: {selectedDetail.titleKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.titleEn} · 층: {selectedDetail.floors.join(", ")}
                    {selectedDetail.needsPower ? " · 전력 필요" : ""}
                  </div>
                </>
              )}

              {selectedDetail.kind === "pmcSpawn" && (
                <>
                  <strong style={{ fontSize: 14, color: "#38bdf8" }}>
                    PMC 스폰 위치: {selectedDetail.spawn.labelKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.spawn.nearbyLabel
                      ? `인근: ${selectedDetail.spawn.nearbyLabel} · `
                      : ""}
                    층: {selectedDetail.spawn.floor.join(", ")} · 스폰 포인트{" "}
                    {selectedDetail.spawn.pointCount}개
                  </div>
                </>
              )}

              {selectedDetail.kind === "scavSpawn" && (
                <>
                  <strong style={{ fontSize: 14, color: "#fbbf24" }}>
                    스캐브 주요 스폰: {selectedDetail.spawn.nameKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.spawn.nameEn}
                    {selectedDetail.spawn.nearbyLabel
                      ? ` · 인근: ${selectedDetail.spawn.nearbyLabel}`
                      : ""}{" "}
                    · 층: {selectedDetail.spawn.floor.join(", ")} · 포인트{" "}
                    {selectedDetail.spawn.pointCount}개
                  </div>
                </>
              )}

              {selectedDetail.kind === "sniperSpawn" && (
                <>
                  <strong style={{ fontSize: 14, color: "#fb7185" }}>
                    저격 스캐브 스폰: {selectedDetail.spawn.labelKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.spawn.labelEn} · 층: {selectedDetail.spawn.floor.join(", ")} ·
                    포인트 {selectedDetail.spawn.pointCount}개
                  </div>
                </>
              )}

              {selectedDetail.kind === "bossSpawn" && (
                <>
                  <strong style={{ fontSize: 14, color: "#d8b4fe" }}>
                    보스 스폰: {selectedDetail.spawn.locationNameKo}
                  </strong>
                  <div style={{ fontSize: 11, color: "var(--text-1)", marginTop: 2 }}>
                    {selectedDetail.spawn.locationNameEn} · 층:{" "}
                    {selectedDetail.spawn.floor.join(", ")} · 스폰 포인트{" "}
                    {selectedDetail.spawn.pointCount}개
                  </div>
                </>
              )}
            </div>

            <button
              type="button"
              className="icon-btn-sm"
              onClick={() => setSelectedDetail(null)}
              aria-label="상세 정보 닫기"
            >
              <X size={14} />
            </button>
          </div>

          {selectedDetail.kind === "quest" && (
            <div className="marker-detail-body">
              <div style={{ color: "var(--text-0)" }}>
                {selectedDetail.objective.descriptionKo}
              </div>
              {selectedDetail.objective.descriptionKo !==
                selectedDetail.objective.descriptionEn && (
                <div style={{ fontSize: 11.5 }}>{selectedDetail.objective.descriptionEn}</div>
              )}

              {selectedDetail.objective.questItem && (
                <div className="marker-detail-item-row">
                  {selectedDetail.objective.questItem.iconLink && (
                    <img
                      src={selectedDetail.objective.questItem.iconLink}
                      alt=""
                    />
                  )}
                  <div>
                    <div style={{ fontWeight: 700, color: "var(--text-0)" }}>
                      획득 퀘스트 아이템: {selectedDetail.objective.questItem.nameKo}
                    </div>
                    <div style={{ fontSize: 11 }}>
                      {selectedDetail.objective.questItem.nameEn}
                    </div>
                  </div>
                </div>
              )}

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: 11,
                  marginTop: 2,
                }}
              >
                <span>
                  좌표: X {selectedDetail.coord.world.x.toFixed(1)}, Y{" "}
                  {selectedDetail.coord.world.y.toFixed(1)}, Z{" "}
                  {selectedDetail.coord.world.z.toFixed(1)}
                </span>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                  <button
                    type="button"
                    className="marker-detail-obj-complete-btn"
                    onClick={() => {
                      const oid = selectedDetail.objective.id;
                      onToggleObjective(oid);
                      setSelectedDetail(null);
                    }}
                  >
                    <Check size={12} />
                    <span>이 목표 완료 체크</span>
                  </button>
                  {selectedDetail.task.wikiLink && (
                    <a
                      href={selectedDetail.task.wikiLink}
                      target="_blank"
                      rel="noreferrer"
                      style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      Wiki 보기 <ExternalLink size={10} />
                    </a>
                  )}
                </div>
              </div>
            </div>
          )}

          {selectedDetail.kind === "lock" && (
            <div className="marker-detail-body">
              {selectedDetail.taskNameKo && (
                <div>
                  연관 활성 퀘스트:{" "}
                  <strong style={{ color: "var(--text-0)" }}>{selectedDetail.taskNameKo}</strong>
                </div>
              )}
              {selectedDetail.iconLink && (
                <div className="marker-detail-item-row">
                  <img src={selectedDetail.iconLink} alt="" />
                  <span>{selectedDetail.titleKo}</span>
                </div>
              )}
            </div>
          )}

          {selectedDetail.kind === "pmcSpawn" && (
            <div className="marker-detail-body">
              <div>레이드 시작 시 PMC 분대가 배정되는 시작 지점 클러스터입니다.</div>
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                좌표: X {selectedDetail.spawn.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.spawn.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.spawn.world.z.toFixed(1)}
              </div>
            </div>
          )}

          {selectedDetail.kind === "scavSpawn" && (
            <div className="marker-detail-body">
              <div>
                AI 스캐브 주요 활동 및 리스폰 구역입니다.{" "}
                {selectedDetail.spawn.outline.length >= 3
                  ? "점선 폴리곤으로 구역 범위를 표시했습니다."
                  : ""}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                Zone ID: {selectedDetail.spawn.zoneName} · 좌표: X{" "}
                {selectedDetail.spawn.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.spawn.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.spawn.world.z.toFixed(1)}
              </div>
            </div>
          )}

          {selectedDetail.kind === "sniperSpawn" && (
            <div className="marker-detail-body">
              <div>고지대·옥상·바위 등 원거리 사격 위치에 고정 배치되는 저격 스캐브 스폰입니다.</div>
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                Zone ID: {selectedDetail.spawn.zoneName} · 좌표: X{" "}
                {selectedDetail.spawn.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.spawn.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.spawn.world.z.toFixed(1)}
              </div>
            </div>
          )}

          {selectedDetail.kind === "btrStop" && (
            <div className="marker-detail-body">
              <div>
                {selectedDetail.stop.noteKo ||
                  "BTR-82A 장갑차가 정차하는 정류장입니다. 운전수 대화·보관함 은신처 전송·목적지 이동 서비스를 이용할 수 있습니다."}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                좌표: X {selectedDetail.stop.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.stop.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.stop.world.z.toFixed(1)}
              </div>
            </div>
          )}

          {selectedDetail.kind === "switch" && (
            <div className="marker-detail-body">
              {selectedDetail.linkedExtracts.length > 0 ? (
                <div>
                  연동 탈출구:{" "}
                  <strong style={{ color: "var(--pmc)" }}>
                    {selectedDetail.linkedExtracts.join(" · ")}
                  </strong>
                </div>
              ) : (
                <div>전력 공급 또는 문/탈출구 활성화를 위한 스위치입니다.</div>
              )}
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                좌표: X {selectedDetail.sw.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.sw.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.sw.world.z.toFixed(1)}
              </div>
            </div>
          )}

          {selectedDetail.kind === "bossSpawn" && (
            <div className="marker-detail-body">
              <div className="boss-detail-list">
                {selectedDetail.spawn.bosses.map((boss) => {
                  const palette = getBossPalette(boss.category);
                  return (
                    <div key={boss.normalizedName} className="boss-detail-row">
                      <div className="boss-portrait">
                        {boss.portraitLink ? (
                          <img src={boss.portraitLink} alt={boss.nameKo} />
                        ) : (
                          <Skull size={18} color={palette.stroke} />
                        )}
                      </div>
                      <div className="boss-detail-main">
                        <div className="boss-detail-top">
                          <strong style={{ color: "var(--text-0)" }}>{boss.nameKo}</strong>
                          <span
                            className="boss-cat-badge"
                            style={{ borderColor: palette.stroke, color: palette.stroke }}
                          >
                            {palette.badge}
                          </span>
                          {boss.locationChance < 1 && (
                            <span className="boss-loc-share">
                              구역 비중 {Math.round(boss.locationChance * 100)}%
                            </span>
                          )}
                        </div>
                        <div className="boss-chance-row">
                          <span className={`boss-chance-pill ${!isPveMode ? "active" : ""}`}>
                            PVP 영구 {formatChancePct(boss.spawnChanceRegular)}
                          </span>
                          <span className={`boss-chance-pill ${isPveMode ? "active" : ""}`}>
                            PVE {formatChancePct(boss.spawnChancePve)}
                          </span>
                        </div>
                        {boss.escorts.length > 0 && (
                          <div className="boss-escort-line">
                            호위:{" "}
                            {boss.escorts
                              .map((e) =>
                                e.minCount === e.maxCount
                                  ? `${e.nameKo} ×${e.minCount}`
                                  : `${e.nameKo} ×${e.minCount}~${e.maxCount}`,
                              )
                              .join(", ")}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: 11, color: "var(--text-2)" }}>
                좌표: X {selectedDetail.spawn.world.x.toFixed(1)}, Y{" "}
                {selectedDetail.spawn.world.y.toFixed(1)}, Z{" "}
                {selectedDetail.spawn.world.z.toFixed(1)}
              </div>
            </div>
          )}
        </div>
      )}

      {/* GIS Studio Status Bar */}
      <div className="map-statusbar" aria-label="지도 상태 바">
        <div className="map-statusbar-left">
          <span>
            MAP: {mapConfig.nameKo} ({mapConfig.nameEn})
          </span>
          <span className="statusbar-sep">·</span>
          <span>
            FLOOR:{" "}
            {floorLayers.find((f) => f.nameEn === activeFloorName)?.nameKo ??
              activeFloorName}
          </span>
          <span className="statusbar-sep">·</span>
          <span>MODE: {renderMode.toUpperCase()}</span>
        </div>
        <div className="map-statusbar-right">
          {plottedPlayer?.inBounds && playerLocation && (
            <>
              <span>
                POS: X {playerLocation.x.toFixed(0)} Z{" "}
                {playerLocation.z.toFixed(0)}
              </span>
              <span className="statusbar-sep">·</span>
            </>
          )}
          <span>
            PINS: {customPins.length}/2{customPins.length === 0 ? " (휠클릭)" : ""}
          </span>
          <span className="statusbar-sep">·</span>
          <span>QUESTS: {mapActiveTasks.length} ACTIVE</span>
          <span className="statusbar-sep">·</span>
          <span>ZOOM: {Math.round(zoom * 100)}%</span>
        </div>
      </div>
    </div>
  );
}
