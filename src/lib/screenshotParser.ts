import type { PlayerLocation } from "../types/tarkov";

function parseFloatTuple(segment: string, expectedLen: number): number[] | null {
  const parts = segment.split(",");
  if (parts.length !== expectedLen) return null;
  const nums: number[] = [];
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) return null;
    const v = Number(trimmed);
    if (!Number.isFinite(v)) return null;
    nums.push(v);
  }
  return nums;
}

function stripDuplicateIndex(stem: string): string {
  if (!stem.endsWith(")")) return stem;
  const idx = stem.lastIndexOf(" (");
  if (idx < 0) return stem;
  const inside = stem.slice(idx + 2, -1);
  if (inside.length > 0 && /^\d+$/.test(inside)) {
    return stem.slice(0, idx);
  }
  return stem;
}

/**
 * Convert Unity left-handed quaternion (qx, qy, qz, qw) to world yaw in degrees [0, 360),
 * where 0° faces +Z (North in Unity world space) and +90° faces +X (East).
 * Uses the forward vector projected onto the XZ plane so yaw remains invariant under camera pitch.
 */
export function quaternionToWorldYawDeg(
  qx: number,
  qy: number,
  qz: number,
  qw: number,
): number | null {
  const normSq = qx * qx + qy * qy + qz * qz + qw * qw;
  if (!Number.isFinite(normSq) || normSq < 0.01 || normSq > 4.0) {
    return null;
  }
  const invNorm = 1 / Math.sqrt(normSq);
  const x = qx * invNorm;
  const y = qy * invNorm;
  const z = qz * invNorm;
  const w = qw * invNorm;

  const fx = 2 * (w * y + x * z);
  const fz = 1 - 2 * (x * x + y * y);
  let yawRad: number;
  if (fx * fx + fz * fz >= 1e-6) {
    yawRad = Math.atan2(fx, fz);
  } else {
    const siny = 2 * (w * y + x * z);
    const cosy = 1 - 2 * (y * y + z * z);
    yawRad = Math.atan2(siny, cosy);
  }
  const deg = (yawRad * 180) / Math.PI;
  return ((deg % 360) + 360) % 360;
}

export function parseTarkovScreenshotFilename(
  rawName: string,
  detectedAtMs = Date.now(),
): PlayerLocation | null {
  const filename = rawName.split(/[/\\]/).pop()?.trim() ?? "";
  if (!filename) return null;

  const dotIdx = filename.lastIndexOf(".");
  if (dotIdx <= 0) return null;
  const ext = filename.slice(dotIdx + 1).toLowerCase();
  if (ext !== "png" && ext !== "jpg" && ext !== "jpeg") return null;

  const stem = stripDuplicateIndex(filename.slice(0, dotIdx));
  const segments: string[] = [];
  for (const rawSeg of stem.split("_")) {
    const bracketIdx = rawSeg.indexOf("]");
    if (bracketIdx >= 0) {
      const before = rawSeg.slice(0, bracketIdx + 1);
      const after = rawSeg.slice(bracketIdx + 1);
      if (before) segments.push(before);
      if (after) segments.push(after);
    } else if (rawSeg) {
      segments.push(rawSeg);
    }
  }

  let posIdx = -1;
  let coords: number[] | null = null;
  for (let i = 0; i < segments.length; i++) {
    const parsed = parseFloatTuple(segments[i], 3);
    if (parsed) {
      posIdx = i;
      coords = parsed;
      break;
    }
  }
  if (posIdx < 0 || !coords) return null;

  let qx: number | null = null;
  let qy: number | null = null;
  let qz: number | null = null;
  let qw: number | null = null;
  let worldYawDeg: number | null = null;

  if (posIdx + 1 < segments.length) {
    const q = parseFloatTuple(segments[posIdx + 1], 4);
    if (q) {
      const yaw = quaternionToWorldYawDeg(q[0], q[1], q[2], q[3]);
      if (yaw != null) {
        [qx, qy, qz, qw] = q;
        worldYawDeg = yaw;
      }
    }
  }

  const tsNorm = segments
    .slice(0, posIdx)
    .join(" ")
    .replaceAll("[", " ")
    .replaceAll("]", "")
    .replace(/\s+/g, " ")
    .trim();

  return {
    filename,
    timestamp: tsNorm || null,
    x: coords[0],
    y: coords[1],
    z: coords[2],
    qx,
    qy,
    qz,
    qw,
    worldYawDeg,
    detectedAtMs,
  };
}

export const SAMPLE_TARKOV_SCREENSHOTS = [
  {
    id: "customs-dorms-3f",
    mapKey: "customs",
    labelKo: "세관 · 기숙사 3층 303호",
    detailKo: "3층 (Y=6.8) · 북동쪽(45°) 시선",
    filename:
      "2026-12-15[14-30]_180.60, 6.80, 149.30_0.00000, 0.38268, 0.00000, 0.92388_14.30 (0).png",
  },
  {
    id: "customs-oldgas-ug",
    mapKey: "customs",
    labelKo: "세관 · 올드 가스 지하",
    detailKo: "지하 (Y=-1.2) · 서쪽(270°) 시선",
    filename:
      "2026-12-15[14-31]_311.00, -1.20, -178.00_0.00000, -0.70711, 0.00000, 0.70711_14.31 (0).png",
  },
  {
    id: "interchange-mall-1f",
    mapKey: "interchange",
    labelKo: "인터체인지 · 울트라 몰 1층",
    detailKo: "몰 1층 (Y=28.6) · 남쪽(180°) 시선",
    filename:
      "2026-12-15[14-32]_-33.20, 28.60, 25.80_0.00000, 1.00000, 0.00000, 0.00000_14.32 (0).png",
  },
  {
    id: "interchange-mall-2f",
    mapKey: "interchange",
    labelKo: "인터체인지 · 울트라 몰 2층",
    detailKo: "몰 2층 (Y=35.2) · 동쪽(90°) 시선",
    filename:
      "2026-12-15[14-33]_-19.40, 35.20, -54.60_0.00000, 0.70711, 0.00000, 0.70711_14.33 (0).png",
  },
] as const;
