import type {
  BuildingSpec,
  MapCalibration,
  MapLabel,
  ProjectedPoint,
  RasterLayerMeta,
} from "../types/tarkov";

export interface CanvasPoint {
  x: number;
  y: number;
}

export interface CanvasBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type RenderMode = "svg" | "raster";

export function applyRotation(x: number, z: number, rotationDeg: number): [number, number] {
  if (!rotationDeg || (x === 0 && z === 0)) {
    return [x, z];
  }
  const rad = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return [x * c - z * s, x * s + z * c];
}

export function worldXZToTilePxZ0(
  x: number,
  z: number,
  cal: MapCalibration,
): [number, number] {
  const rot = cal.coordinateRotation || 0;
  const [rx, rz] = applyRotation(x, z, rot);
  const [sx, mx, syMag, my] = cal.transform;
  const sy = -syMag;
  return [sx * rx + mx, sy * rz + my];
}

export function projectPointToCanvas(
  projected: ProjectedPoint | null | undefined,
  mode: RenderMode,
  cal: MapCalibration | null,
  rasterMeta: RasterLayerMeta | null,
): CanvasPoint | null {
  if (!projected || !cal) return null;

  if (mode === "svg") {
    if (
      typeof projected.svgX === "number" &&
      typeof projected.svgY === "number" &&
      cal.svgViewBox
    ) {
      return {
        x: projected.svgX - cal.svgViewBox.x,
        y: projected.svgY - cal.svgViewBox.y,
      };
    }
    if (cal.svgViewBox) {
      return {
        x: projected.normX * cal.svgViewBox.width,
        y: projected.normY * cal.svgViewBox.height,
      };
    }
    return null;
  }

  if (!rasterMeta) return null;
  const [px, py] = projected.tilePxZ0;
  const spanX = rasterMeta.z0MaxX - rasterMeta.z0MinX;
  const spanY = rasterMeta.z0MaxY - rasterMeta.z0MinY;
  if (!spanX || !spanY) return null;

  return {
    x: ((px - rasterMeta.z0MinX) / spanX) * rasterMeta.widthPx,
    y: ((py - rasterMeta.z0MinY) / spanY) * rasterMeta.heightPx,
  };
}

export function projectWorldXZToCanvas(
  x: number,
  z: number,
  mode: RenderMode,
  cal: MapCalibration | null,
  rasterMeta: RasterLayerMeta | null,
): CanvasPoint | null {
  if (!cal || !cal.transform || !cal.bounds) return null;
  const [px, py] = worldXZToTilePxZ0(x, z, cal);

  if (mode === "svg") {
    const box = cal.svgBoundsBoxZ0 || cal.boundsBoxZ0;
    if (!box || !box.width || !box.height || !cal.svgViewBox) return null;
    const normX = (px - box.minX) / box.width;
    const normY = (py - box.minY) / box.height;
    return {
      x: normX * cal.svgViewBox.width,
      y: normY * cal.svgViewBox.height,
    };
  }

  if (!rasterMeta) return null;
  const spanX = rasterMeta.z0MaxX - rasterMeta.z0MinX;
  const spanY = rasterMeta.z0MaxY - rasterMeta.z0MinY;
  if (!spanX || !spanY) return null;

  return {
    x: ((px - rasterMeta.z0MinX) / spanX) * rasterMeta.widthPx,
    y: ((py - rasterMeta.z0MinY) / spanY) * rasterMeta.heightPx,
  };
}

export function canvasToWorldXZ(
  cx: number,
  cy: number,
  mode: RenderMode,
  cal: MapCalibration | null,
  rasterMeta: RasterLayerMeta | null,
): { x: number; z: number } | null {
  if (!cal || !cal.transform || cal.transform.length < 4) return null;
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;

  let px: number;
  let py: number;
  if (mode === "svg") {
    const box = cal.svgBoundsBoxZ0 || cal.boundsBoxZ0;
    if (
      !box ||
      !box.width ||
      !box.height ||
      !cal.svgViewBox ||
      !cal.svgViewBox.width ||
      !cal.svgViewBox.height
    ) {
      return null;
    }
    px = box.minX + (cx / cal.svgViewBox.width) * box.width;
    py = box.minY + (cy / cal.svgViewBox.height) * box.height;
  } else {
    if (!rasterMeta || !rasterMeta.widthPx || !rasterMeta.heightPx) return null;
    const spanX = rasterMeta.z0MaxX - rasterMeta.z0MinX;
    const spanY = rasterMeta.z0MaxY - rasterMeta.z0MinY;
    if (!spanX || !spanY) return null;
    px = rasterMeta.z0MinX + (cx / rasterMeta.widthPx) * spanX;
    py = rasterMeta.z0MinY + (cy / rasterMeta.heightPx) * spanY;
  }

  const [sx, mx, syMag, my] = cal.transform;
  const sy = -syMag;
  if (!sx || !sy) return null;

  const rx = (px - mx) / sx;
  const rz = (py - my) / sy;
  const [x, z] = applyRotation(rx, rz, -(cal.coordinateRotation || 0));
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

export function computeWorldDistance2D(
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): number {
  return Math.hypot(x2 - x1, z2 - z1);
}

export function computeMapBearingDeg(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  cal: MapCalibration | null,
): number {
  const worldDeg = (Math.atan2(toX - fromX, toZ - fromZ) * 180) / Math.PI;
  return computeMapHeadingDeg(worldDeg, cal);
}

export function formatDistanceMeters(meters: number, detailed = false): string {
  if (!Number.isFinite(meters)) return "-";
  if (detailed) return `${meters.toFixed(1)}m`;
  return meters < 100 ? `${meters.toFixed(1)}m` : `${Math.round(meters)}m`;
}

function pointInWorldBounds(x: number, z: number, wb: [number, number][]): boolean {
  if (!wb || wb.length < 2) return false;
  const minX = Math.min(wb[0][0], wb[1][0]);
  const maxX = Math.max(wb[0][0], wb[1][0]);
  const minZ = Math.min(wb[0][1], wb[1][1]);
  const maxZ = Math.max(wb[0][1], wb[1][1]);
  return x >= minX && x <= maxX && z >= minZ && z <= maxZ;
}

export function resolveLabelFloor(label: MapLabel, cal: MapCalibration | null): string {
  if (!cal) return "Ground Level";
  const top = label.top;
  const bottom = label.bottom;
  if (top == null && bottom == null) return "Ground Level";

  const hi = top != null ? top : (bottom as number);
  const lo = bottom != null ? bottom : (top as number);
  const mid = (hi + lo) / 2;

  for (const layer of cal.layers || []) {
    for (const ext of layer.extents || []) {
      const [hmin, hmax] = ext.height;
      if (mid >= hmin && mid < hmax) {
        if (ext.bounds && label.position) {
          if (ext.bounds.some((b) => pointInWorldBounds(label.position[0], label.position[1], b))) {
            return layer.name;
          }
        } else {
          return layer.name;
        }
      }
    }
  }
  return "Ground Level";
}

export function getBuildingCanvasBox(
  building: BuildingSpec,
  mode: RenderMode,
  cal: MapCalibration | null,
  rasterMeta: RasterLayerMeta | null,
): CanvasBox | null {
  const pb = building.projectedBounds;
  if (!pb || !cal) return null;

  if (mode === "svg" && cal.svgViewBox) {
    if (pb.svgBox) {
      const [x0, y0, x1, y1] = pb.svgBox;
      return {
        x: x0 - cal.svgViewBox.x,
        y: y0 - cal.svgViewBox.y,
        width: Math.max(1, x1 - x0),
        height: Math.max(1, y1 - y0),
      };
    }
    const [nx0, ny0, nx1, ny1] = pb.normBox;
    return {
      x: nx0 * cal.svgViewBox.width,
      y: ny0 * cal.svgViewBox.height,
      width: Math.max(1, (nx1 - nx0) * cal.svgViewBox.width),
      height: Math.max(1, (ny1 - ny0) * cal.svgViewBox.height),
    };
  }

  if (!rasterMeta) return null;
  const [zx0, zy0, zx1, zy1] = pb.tilePxZ0Box;
  const spanX = rasterMeta.z0MaxX - rasterMeta.z0MinX;
  const spanY = rasterMeta.z0MaxY - rasterMeta.z0MinY;
  if (!spanX || !spanY) return null;
  const x0 = ((zx0 - rasterMeta.z0MinX) / spanX) * rasterMeta.widthPx;
  const x1 = ((zx1 - rasterMeta.z0MinX) / spanX) * rasterMeta.widthPx;
  const y0 = ((zy0 - rasterMeta.z0MinY) / spanY) * rasterMeta.heightPx;
  const y1 = ((zy1 - rasterMeta.z0MinY) / spanY) * rasterMeta.heightPx;
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    width: Math.max(1, Math.abs(x1 - x0)),
    height: Math.max(1, Math.abs(y1 - y0)),
  };
}

export function getShortFloorBadge(floorName: string): string {
  const low = floorName.toLowerCase();
  if (low.includes("2nd") || low.includes("second")) return "2F";
  if (low.includes("3rd") || low.includes("third")) return "3F";
  if (low.includes("4th")) return "4F";
  if (low.includes("5th")) return "5F";
  if (
    low.includes("under") ||
    low.includes("garage") ||
    low.includes("tunnel") ||
    low.includes("bunker") ||
    low.includes("technical") ||
    low.includes("basement")
  ) {
    return "B1";
  }
  if (low.includes("ground")) return "1F";
  return floorName.slice(0, 4);
}

/**
 * Resolve floor layer name for a 3D Unity world position (x, y, z).
 * Bounded extents take precedence over unbounded extents, and higher hmin wins on overlap.
 */
export function resolveWorldFloor(
  x: number,
  y: number,
  z: number,
  cal: MapCalibration | null,
  fallbackFloor = "Ground Level",
): string {
  if (!cal?.layers?.length) return fallbackFloor;

  const boundedMatches: { name: string; hmin: number }[] = [];
  const unboundedMatches: { name: string; hmin: number }[] = [];

  for (const layer of cal.layers) {
    for (const ext of layer.extents || []) {
      const [hmin, hmax] = ext.height;
      if (y < hmin || y >= hmax) continue;

      if (ext.bounds && ext.bounds.length > 0) {
        if (ext.bounds.some((b) => pointInWorldBounds(x, z, b))) {
          boundedMatches.push({ name: layer.name, hmin });
        }
      } else {
        unboundedMatches.push({ name: layer.name, hmin });
      }
    }
  }

  if (boundedMatches.length > 0) {
    boundedMatches.sort((a, b) => b.hmin - a.hmin);
    return boundedMatches[0].name;
  }
  if (unboundedMatches.length > 0) {
    unboundedMatches.sort((a, b) => b.hmin - a.hmin);
    return unboundedMatches[0].name;
  }
  return fallbackFloor;
}

export function computeMapHeadingDeg(
  worldYawDeg: number,
  cal: MapCalibration | null,
): number {
  const rot = cal?.coordinateRotation || 0;
  return (((worldYawDeg - rot) % 360) + 360) % 360;
}

export function isWorldPointInMapBounds(
  x: number,
  z: number,
  cal: MapCalibration | null,
  margin = 60,
): boolean {
  if (!cal?.bounds || cal.bounds.length < 2) return true;
  const minX = Math.min(cal.bounds[0][0], cal.bounds[1][0]);
  const maxX = Math.max(cal.bounds[0][0], cal.bounds[1][0]);
  const minZ = Math.min(cal.bounds[0][1], cal.bounds[1][1]);
  const maxZ = Math.max(cal.bounds[0][1], cal.bounds[1][1]);
  return x >= minX - margin && x <= maxX + margin && z >= minZ - margin && z <= maxZ + margin;
}

const COMPASS_LABELS = [
  "북(N)",
  "북동(NE)",
  "동(E)",
  "남동(SE)",
  "남(S)",
  "남서(SW)",
  "서(W)",
  "북서(NW)",
] as const;

export function getCompassLabel(headingDeg: number): string {
  const norm = ((headingDeg % 360) + 360) % 360;
  const idx = Math.round(norm / 45) % 8;
  return COMPASS_LABELS[idx];
}
