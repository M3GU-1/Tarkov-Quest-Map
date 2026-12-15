import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  ExternalLink,
  KeyRound,
  Layers,
  LogOut,
  Maximize2,
  Navigation,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  SlidersHorizontal,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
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
  RasterLayerMeta,
  TarkovTask,
  TaskCoordinate,
  TaskObjective,
  TransitPoi,
} from "../types/tarkov";
import { extractSvgInner, loadSvgText } from "../lib/dataLoader";
import {
  computeMapHeadingDeg,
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
  hiddenTaskIds: Set<string>;
  overlays: OverlaySettings;
  onUpdateOverlays: (next: OverlaySettings) => void;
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
      kind: "lock";
      markerId: string;
      titleKo: string;
      titleEn: string;
      lockType?: string;
      needsPower: boolean;
      floors: string[];
      iconLink?: string;
      taskNameKo?: string;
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
  hiddenTaskIds,
  overlays,
  onUpdateOverlays,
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

  const canSvg = Boolean(cal?.localSvgPath && cal?.svgViewBox);
  const canRaster = Boolean(cal?.rasterLayers && cal.rasterLayers.length > 0);

  const [renderMode, setRenderMode] = useState<RenderMode>(canSvg ? "svg" : "raster");
  const [activeFloorName, setActiveFloorName] = useState<string>("Ground Level");
  const [svgMarkup, setSvgMarkup] = useState<string>("");
  const [overlayPanelOpen, setOverlayPanelOpen] = useState(false);
  const [hoveredExtractId, setHoveredExtractId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<SelectedDetail | null>(null);
  const [pinnedLabelIds, setPinnedLabelIds] = useState<Set<string>>(() => new Set());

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
        for (const c of o.coordinates) {
          if (c.canonicalMapKey !== mapKey) continue;
          for (const fl of c.floor || ["Ground Level"]) {
            counts[fl] = (counts[fl] ?? 0) + 1;
          }
        }
      }
    }
    return counts;
  }, [mapActiveTasks, hiddenTaskIds, mapKey]);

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
  }, [cal, overlays.quests, mapActiveTasks, hiddenTaskIds, mapKey, renderMode, activeRasterMeta, activeFloorName]);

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
  }, [cal, overlays.quests, mapActiveTasks, hiddenTaskIds, mapKey, renderMode, activeRasterMeta, activeFloorName]);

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
    if (e.button !== 0) return;
    if (
      (e.target as HTMLElement).closest(
        ".map-pin-anchor, .player-pin-anchor, .player-oob-banner, .hud-panel, .hud-pill-btn, .marker-detail-card, .floor-btn, .provisional-banner",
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
              className={`hud-pill-btn ${overlayPanelOpen ? "accent" : ""}`}
              onClick={() => setOverlayPanelOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} />
              <span>표시 레이어</span>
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

      {/* Selected Marker Detail Card */}
      {selectedDetail && (
        <div className="hud-panel marker-detail-card">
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
        </div>
      )}
    </div>
  );
}
