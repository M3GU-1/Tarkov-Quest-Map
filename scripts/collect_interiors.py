#!/usr/bin/env python3
"""
Escape From Tarkov — Multi-Floor & Building Interior Data Collector

Collects and structures interior building layouts across ALL 13 canonical EFT maps:
  1. Stitches remaining coordinate-calibrated multi-floor raster maps from assets.tarkov.dev:
       - Customs 0.16 Rework: underground, 2nd, 3rd, 4th (completes all 5 floors)
       - Reserve: main, 2nd, 3rd, 4th, 5th, bunkers (all 6 floors incl. multi-story buildings)
       - Factory: main, 2nd, 3rd, tunnels (all 4 floors)
       - Ground Zero: main, 2nd, 3rd, garage (all 4 floors)
  2. Downloads dedicated high-readability 2D/3D building interior cutaway & schematic reference
     maps from the-hideout/tarkov-dev (public/maps/) with author & license attribution.
  3. Builds data/maps/interiors.json: unified per-map floor stack (SVG group rules + raster/tile
     layers + Korean/English names), major multi-floor building zoom bounding boxes, per-floor
     interior store/room labels & locked room numbers with exact 3D + projected 2D coords, and
     linked interior cutaway reference maps.
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import io
import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SVG_DIR = DATA_DIR / "maps" / "svg"
RASTER_DIR = DATA_DIR / "maps" / "raster"
INTERIORS_IMG_DIR = DATA_DIR / "maps" / "interiors"

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "tarkovQuestMap-interiors-collector/1.0",
    "Accept": "*/*",
})

TARKOV_DEV_PUBLIC_MAPS = "https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/public/maps"


# ---------------------------------------------------------------------------
# Coordinate helpers (same math as collect_tarkov_data.py)
# ---------------------------------------------------------------------------

def apply_rotation(x: float, z: float, rotation_deg: float) -> tuple[float, float]:
    if not rotation_deg or (x == 0 and z == 0):
        return x, z
    rad = math.radians(rotation_deg)
    c, s = math.cos(rad), math.sin(rad)
    return x * c - z * s, x * s + z * c


def world_to_tile_px_z0(x: float, z: float, transform: list[float], rot: float) -> tuple[float, float]:
    rx, rz = apply_rotation(x, z, rot)
    return transform[0] * rx + transform[1], -transform[2] * rz + transform[3]


def project_xz(x: float, z: float, cal: dict[str, Any]) -> dict[str, Any] | None:
    if not cal or not cal.get("transform") or not cal.get("bounds"):
        return None
    rot = cal.get("coordinateRotation", 0) or 0
    px, py = world_to_tile_px_z0(x, z, cal["transform"], rot)
    box = cal.get("svgBoundsBoxZ0") or cal["boundsBoxZ0"]
    norm_x = (px - box["minX"]) / box["width"] if box["width"] else 0.0
    norm_y = (py - box["minY"]) / box["height"] if box["height"] else 0.0
    res: dict[str, Any] = {
        "tilePxZ0": [round(px, 4), round(py, 4)],
        "normX": round(norm_x, 6),
        "normY": round(norm_y, 6),
    }
    vb = cal.get("svgViewBox")
    if vb:
        res["svgX"] = round(vb["x"] + norm_x * vb["width"], 3)
        res["svgY"] = round(vb["y"] + norm_y * vb["height"], 3)
    return res


def project_world_bounds(wb: list[list[float]], cal: dict[str, Any]) -> dict[str, Any] | None:
    """Project a world XZ bounding box [[x0, z0], [x1, z1]] into normalized & SVG rectangles."""
    x0, z0 = wb[0][0], wb[0][1]
    x1, z1 = wb[1][0], wb[1][1]
    corners = [(x0, z0), (x0, z1), (x1, z0), (x1, z1)]
    pts = [project_xz(cx, cz, cal) for cx, cz in corners]
    pts = [p for p in pts if p]
    if not pts:
        return None
    nxs = [p["normX"] for p in pts]
    nys = [p["normY"] for p in pts]
    z0xs = [p["tilePxZ0"][0] for p in pts]
    z0ys = [p["tilePxZ0"][1] for p in pts]
    out: dict[str, Any] = {
        "normBox": [round(min(nxs), 6), round(min(nys), 6), round(max(nxs), 6), round(max(nys), 6)],
        "tilePxZ0Box": [round(min(z0xs), 3), round(min(z0ys), 3), round(max(z0xs), 3), round(max(z0ys), 3)],
    }
    if "svgX" in pts[0]:
        sxs = [p["svgX"] for p in pts]
        sys_ = [p["svgY"] for p in pts]
        out["svgBox"] = [round(min(sxs), 2), round(min(sys_), 2), round(max(sxs), 2), round(max(sys_), 2)]
    return out


def point_in_world_bounds(x: float, z: float, wb: list[list[float]], pad: float = 0.0) -> bool:
    min_x, max_x = min(wb[0][0], wb[1][0]) - pad, max(wb[0][0], wb[1][0]) + pad
    min_z, max_z = min(wb[0][1], wb[1][1]) - pad, max(wb[0][1], wb[1][1]) + pad
    return min_x <= x <= max_x and min_z <= z <= max_z


# ---------------------------------------------------------------------------
# Step 1: Stitch Remaining Coordinate-Calibrated Multi-Floor Raster Layers
# ---------------------------------------------------------------------------

def stitch_tile_layer(
    tile_template: str,
    zoom: int,
    tile_size: int,
    tx_range: tuple[int, int],
    ty_range: tuple[int, int],
    out_file: Path,
    transparent_bg: bool = True,
    reuse_existing: bool = False,
) -> dict[str, Any] | None:
    x0, x1 = tx_range
    y0, y1 = ty_range
    scale = 2 ** zoom

    if reuse_existing and out_file.exists():
        with Image.open(out_file) as existing:
            w_px, h_px = existing.size
        return {
            "file": str(out_file.relative_to(ROOT)),
            "zoom": zoom,
            "tileSize": tile_size,
            "widthPx": w_px,
            "heightPx": h_px,
            "tilesFetched": (x1 - x0 + 1) * (y1 - y0 + 1),
            "tilesTotal": (x1 - x0 + 1) * (y1 - y0 + 1),
            "z0MinX": (x0 * tile_size) / scale,
            "z0MaxX": ((x1 + 1) * tile_size) / scale,
            "z0MinY": (y0 * tile_size) / scale,
            "z0MaxY": ((y1 + 1) * tile_size) / scale,
            "sizeBytes": out_file.stat().st_size,
            "isOverlay": transparent_bg,
        }

    cols = x1 - x0 + 1
    rows = y1 - y0 + 1
    bg = (0, 0, 0, 0) if transparent_bg else (14, 18, 24, 255)
    canvas = Image.new("RGBA", (cols * tile_size, rows * tile_size), bg)
    coords = [(tx, ty) for tx in range(x0, x1 + 1) for ty in range(y0, y1 + 1)]
    found = 0

    def fetch_tile(xy: tuple[int, int]) -> tuple[int, int, bytes | None]:
        tx, ty = xy
        url = tile_template.replace("{z}", str(zoom)).replace("{x}", str(tx)).replace("{y}", str(ty))
        try:
            r = SESSION.get(url, timeout=15)
            if r.status_code == 200 and r.content:
                return tx, ty, r.content
        except Exception:
            pass
        return tx, ty, None

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as ex:
        for tx, ty, raw in ex.map(fetch_tile, coords):
            if raw:
                try:
                    timg = Image.open(io.BytesIO(raw)).convert("RGBA")
                    canvas.paste(timg, ((tx - x0) * tile_size, (ty - y0) * tile_size), timg)
                    found += 1
                except Exception:
                    pass

    if found == 0:
        return None

    out_file.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_file, format="PNG", optimize=True)
    return {
        "file": str(out_file.relative_to(ROOT)),
        "zoom": zoom,
        "tileSize": tile_size,
        "widthPx": canvas.width,
        "heightPx": canvas.height,
        "tilesFetched": found,
        "tilesTotal": len(coords),
        "z0MinX": (x0 * tile_size) / scale,
        "z0MaxX": ((x1 + 1) * tile_size) / scale,
        "z0MinY": (y0 * tile_size) / scale,
        "z0MaxY": ((y1 + 1) * tile_size) / scale,
        "sizeBytes": out_file.stat().st_size,
        "isOverlay": transparent_bg,
    }


MULTI_FLOOR_RASTER_TARGETS = [
    # Customs 0.16 Rework — remaining 4 interior floor overlays (transparent PNG overlays over customs_0.16_main!)
    ("customs", "Underground", "customs_0.16_underground.png", 3, 256, (0, 7), (1, 6), True,
     "https://assets.tarkov.dev/maps/customs_0.16/underground/{z}/{x}/{y}.png"),
    ("customs", "2nd Floor", "customs_0.16_2nd.png", 3, 256, (0, 7), (1, 6), True,
     "https://assets.tarkov.dev/maps/customs_0.16/2nd/{z}/{x}/{y}.png"),
    ("customs", "3rd Floor", "customs_0.16_3rd.png", 3, 256, (0, 7), (1, 6), True,
     "https://assets.tarkov.dev/maps/customs_0.16/3rd/{z}/{x}/{y}.png"),
    ("customs", "4th Floor", "customs_0.16_4th.png", 3, 256, (0, 7), (1, 6), True,
     "https://assets.tarkov.dev/maps/customs_0.16/4th/{z}/{x}/{y}.png"),

    # Reserve — all 6 calibrated floors (SVG lacks 2nd-5th floors of Pawn/Bishop/Knight/King/Dome!)
    ("reserve", "Ground Level", "reserve_main.png", 3, 256, (0, 7), (0, 7), False,
     "https://assets.tarkov.dev/maps/reserve/main/{z}/{x}/{y}.png"),
    ("reserve", "2nd Floor", "reserve_2nd.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/reserve/2nd/{z}/{x}/{y}.png"),
    ("reserve", "3rd Floor", "reserve_3rd.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/reserve/3rd/{z}/{x}/{y}.png"),
    ("reserve", "4th Floor", "reserve_4th.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/reserve/4th/{z}/{x}/{y}.png"),
    ("reserve", "5th Floor", "reserve_5th.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/reserve/5th/{z}/{x}/{y}.png"),
    ("reserve", "Bunkers", "reserve_bunkers.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/reserve/bunkers/{z}/{x}/{y}.png"),

    # Factory (Reworked) — all 4 floors
    ("factory", "Ground Level", "factory_main.png", 3, 256, (0, 7), (0, 7), False,
     "https://assets.tarkov.dev/maps/factory/main/{z}/{x}/{y}.png"),
    ("factory", "Tunnels", "factory_tunnels.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/factory/tunnels/{z}/{x}/{y}.png"),
    ("factory", "2nd Floor", "factory_2nd.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/factory/2nd/{z}/{x}/{y}.png"),
    ("factory", "3rd Floor", "factory_3rd.png", 3, 256, (0, 7), (0, 7), True,
     "https://assets.tarkov.dev/maps/factory/3rd/{z}/{x}/{y}.png"),

    # Ground Zero — all 4 floors
    ("ground-zero", "Ground Level", "ground-zero_main.png", 3, 256, (1, 6), (0, 7), False,
     "https://assets.tarkov.dev/maps/groundzero/main_summer/{z}/{x}/{y}.png"),
    ("ground-zero", "Garage", "ground-zero_garage.png", 3, 256, (1, 6), (0, 7), True,
     "https://assets.tarkov.dev/maps/groundzero/garage/{z}/{x}/{y}.png"),
    ("ground-zero", "2nd Floor", "ground-zero_2nd.png", 3, 256, (1, 6), (0, 7), True,
     "https://assets.tarkov.dev/maps/groundzero/2nd/{z}/{x}/{y}.png"),
    ("ground-zero", "3rd Floor", "ground-zero_3rd.png", 3, 256, (1, 6), (0, 7), True,
     "https://assets.tarkov.dev/maps/groundzero/3rd/{z}/{x}/{y}.png"),
]


# ---------------------------------------------------------------------------
# Step 2: Dedicated Interior Cutaway & Room-Number Reference Maps
# ---------------------------------------------------------------------------

INTERIOR_REFERENCE_MAPS = [
    {
        "id": "interchange-2d-mall",
        "mapKey": "interchange",
        "filename": "interchange-2d.jpg",
        "titleEn": "ULTRA Mall 1F / 2F / Underground Garage Detailed Interior Map",
        "titleKo": "울트라 몰 1층·2층·지하주차장 매장별 상세 내부 지도",
        "coversBuildings": ["ultra-mall"],
        "author": "Lorathor / Alpha_Slone",
        "authorLink": "https://tarkov.dev/map/interchange-2d",
        "license": "Community / tarkov.dev reference",
        "highlightsKo": "주차장(A~D), 몰 1층(IDEA·OLI·Goshan·KIBA·Mantis·Rasmussen·Texho 등), 몰 2층(Techlight·Ultra Med·Burger Spot 등) 전체 매장명·에스컬레이터·열쇠 방 표기",
    },
    {
        "id": "customs-3d-dorms",
        "mapKey": "customs",
        "filename": "customs-3d-dorms.jpg",
        "titleEn": "Customs 2-Story & 3-Story Dorms Room-by-Room Cutaway",
        "titleKo": "세관 2층·3층 기숙사 전체 방번호 단면도",
        "coversBuildings": ["dorms"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "3층 기숙사(101~316·마크방·관리자방) & 2층 기숙사(101~218) 전 객실 번호, 잠긴 문, 막힌 문, 창문 진입로, 계단 표기",
    },
    {
        "id": "shoreline-3d-resort",
        "mapKey": "shoreline",
        "filename": "shoreline-3d-resort.jpg",
        "titleEn": "Shoreline Health Resort (West / Admin / East Wings) Floor-by-Floor Map",
        "titleKo": "해안선 리조트 (서동·중앙행정동·동동) 전 층 방번호 도면",
        "coversBuildings": ["health-resort"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "서동/동동 1~3층·옥상·지하(수영장·체육관·미궁 트랜짓 포함) 전 객실 번호(101~328), 열쇠 방, 키카드 스폰, 바닥 구멍 이동 경로",
    },
    {
        "id": "reserve-3d-tunnels",
        "mapKey": "reserve",
        "filename": "reserve-3d-tunnels.jpg",
        "titleEn": "Reserve Underground Bunker & D-2 Tunnels Map",
        "titleKo": "리저브 지하 벙커 & D-2 터널 상세 내부도",
        "coversBuildings": ["command-bunkers", "d2-tunnels"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "지하 사령부(전력 스위치), D-2 탈출구, 폰/비숍/킹/돔(퀸) 지상 연결 계단 위치 및 레이더 스폰 구역",
    },
    {
        "id": "streets-3d-lexos",
        "mapKey": "streets-of-tarkov",
        "filename": "streets-3d-lexos.jpg",
        "titleEn": "Streets of Tarkov — LexOs Car Dealership Interior & Kaban Compound",
        "titleKo": "타르코프 시내 — 렉소스(LexOs) 자동차 대리점 내부 & 카반 요새",
        "coversBuildings": ["lexos"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "렉소스 내부 구조, 클레이모어 매설 위치, 고정 중기관총/유탄 위치, Aspect 사무실 열쇠 방",
    },
    {
        "id": "factory-2d-re3mr",
        "mapKey": "factory",
        "filename": "factory-2d.jpg",
        "titleEn": "Factory (Reworked) Multi-Level Interior Map",
        "titleKo": "공장(리워크) 전 층 내부 구조도",
        "coversBuildings": ["factory-complex"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "사무실 1~3층, 지하 터널, 메드 텐트, 사일로, 캣워크 동선 및 탈출구",
    },
    {
        "id": "ground-zero-2d",
        "mapKey": "ground-zero",
        "filename": "ground-zero-2d.jpg",
        "titleEn": "Ground Zero Buildings & Underground Garage Interior Reference",
        "titleKo": "그라운드 제로 주요 건물 & 지하주차장 내부 참고도",
        "coversBuildings": ["terragroup-gz", "gz-garage", "empire-capital"],
        "author": "xTycho",
        "authorLink": "https://tarkov.dev/map/ground-zero-2d",
        "license": "Community / tarkov.dev reference",
        "highlightsKo": "테라그룹 1~2층(과학자 방), 엠파이어(중기관총), 캐피탈 인사이트(유탄발사기), 나카타니, 지하주차장",
    },
    {
        "id": "labs-2d",
        "mapKey": "the-lab",
        "filename": "labs-2d.jpg",
        "titleEn": "The Lab — 1F / 2F / Basement Keycard Rooms & Extracts Schematic",
        "titleKo": "연구소 — 지하·1층·2층 키카드 방 & 탈출 스위치 도면",
        "coversBuildings": ["the-lab-facility"],
        "author": "monkimonkimonk",
        "authorLink": "https://tarkov.dev/map/labs-2d",
        "license": "Community / tarkov.dev reference",
        "highlightsKo": "레드·블루·그린·블랙·바이올렛·옐로우 키카드 방, 관리자실, 거주 구역, 엘리베이터/하수구 탈출구",
    },
    {
        "id": "labyrinth-2d",
        "mapKey": "the-labyrinth",
        "filename": "labyrinth-2d.jpg",
        "titleEn": "The Labyrinth — Full Interior Rooms & Trap Rooms Schematic",
        "titleKo": "미궁 — 전체 구역·트랩 스폰방·중앙 연구실 내부 도면",
        "coversBuildings": ["labyrinth-complex"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "스폰 퍼즐 방, 관찰실·고문실·시체실·중앙 연구실 열쇠 위치 및 탈출구",
    },
    {
        "id": "icebreaker-2d",
        "mapKey": "icebreaker",
        "filename": "icebreaker-2d.jpg",
        "titleEn": "Icebreaker — All 14 Decks Side-by-Side & Ship Side Profile",
        "titleKo": "쇄빙선 — 전 갑판(-3층~10층) 단면도 및 선체 측면 구조",
        "coversBuildings": ["icebreaker-vessel"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "엔진룸·연료펌프·보안실·의무실·헬기장·체력단련실·선원숙소·장교갑판·함교 전 층 구조 및 키카드·키패드·드롭다운 경로",
    },
    {
        "id": "terminal-2d",
        "mapKey": "terminal",
        "filename": "terminal-2d.jpg",
        "titleEn": "Terminal — Facility Layout & Interior Access Map",
        "titleKo": "터미널 — 항만 시설 및 내부 구역 구조도",
        "coversBuildings": ["terminal-facility"],
        "author": "re3mr",
        "authorLink": "https://reemr.se",
        "license": "CC BY-NC-SA 4.0",
        "highlightsKo": "터미널 항만 내부 동선, 부두·창고 구역, 엔딩 탈출 경로",
    },
    {
        "id": "lighthouse-2d",
        "mapKey": "lighthouse",
        "filename": "lighthouse-2d.jpg",
        "titleEn": "Lighthouse — Water Treatment Plant & Chalets Detailed Map",
        "titleKo": "등대 — 정수장(1·2·3동)·샬레·등대섬 상세 구조도",
        "coversBuildings": ["water-treatment", "chalets", "lighthouse-island"],
        "author": "Shebuka & Jindouz",
        "authorLink": "https://tarkov.dev/map/lighthouse-2d",
        "license": "Community / tarkov.dev reference",
        "highlightsKo": "정수장 1/2/3동 내부·옥상 로그 거점, 상단/하단 샬레, 등대섬 레이더 기지",
    },
]


# ---------------------------------------------------------------------------
# Curated Major Multi-Floor / Interior Building Zoom Boxes (Unity XZ bounds)
# Derived directly from tarkov.dev extents + verified map coordinates
# ---------------------------------------------------------------------------

CURATED_BUILDINGS: dict[str, list[dict[str, Any]]] = {
    "interchange": [
        {
            "id": "ultra-mall",
            "nameEn": "ULTRA Shopping Mall (Garage + 1F + 2F)",
            "nameKo": "울트라 쇼핑몰 (지하주차장 · 1층 · 2층)",
            "worldBounds": [[120, 218], [-222, -327]],
            "floors": ["Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "인터체인지 핵심 전장. 지하주차장(A~D), 몰 1층(IDEA·Goshan·OLI·KIBA·Mantis·Rasmussen·Texho 등), 몰 2층(Techlight·Ultra Med·Burger Spot 등) 3개 층으로 구성",
        },
        {
            "id": "power-station",
            "nameEn": "Power Station",
            "nameKo": "발전소 (파워 스테이션)",
            "worldBounds": [[-155, -280], [-235, -360]],
            "floors": ["Ground Level"],
            "descriptionKo": "몰 전력(KIBA·Ultra Med·Safe Room) 스위치 및 차량 탈출구 위치",
        },
    ],
    "customs": [
        {
            "id": "dorms",
            "nameEn": "Dorms (2-Story & 3-Story)",
            "nameKo": "기숙사 (2층 기숙사 · 3층 기숙사)",
            "worldBounds": [[250, 195], [155, 115]],
            "floors": ["Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "2층 기숙사(101~218호) 및 3층 기숙사(101~316호, 314 마크방, 관리자방)",
        },
        {
            "id": "central-factory-016",
            "nameEn": "Central Industrial / 0.16 Rework Factory Buildings (Warehouse 17, Boiler, Oilrig & Panda)",
            "nameKo": "중앙 공장단지 (0.16 리워크 내부 확장 건물군 · 1~4층/지하)",
            "worldBounds": [[285, 65], [15, -90]],
            "floors": ["Underground", "Ground Level", "2nd Floor", "3rd Floor", "4th Floor"],
            "descriptionKo": "0.16 패치로 내부가 전면 개방된 중앙 공장 건물군(창고 17, 보일러실, 오일리그·판다 건물 1~4층)",
        },
        {
            "id": "fortress-crackhouse",
            "nameEn": "Fortress (Stronghold) & Crackhouse",
            "nameKo": "요새 (스트롱홀드) & 크랙하우스",
            "worldBounds": [[245, 5], [70, -175]],
            "floors": ["Underground", "Ground Level", "2nd Floor"],
            "descriptionKo": "요새 1~2층(지하 ZB-013 포함) 및 인텔 건물(크랙하우스) 1~2층",
        },
        {
            "id": "big-red",
            "nameEn": "Big Red (Customs Terminal / Tarcone Director's Office)",
            "nameKo": "빅 레드 (세관 창고 · 타르콘 소장실 2층)",
            "worldBounds": [[-175, -75], [-255, -150]],
            "floors": ["Ground Level", "2nd Floor"],
            "descriptionKo": "서측 창고 메인 홀 및 2층 타르콘 이사 사무실(Delivery from the Past 등)",
        },
    ],
    "shoreline": [
        {
            "id": "health-resort",
            "nameEn": "Azure Coast Health Resort (West / Admin / East Wings)",
            "nameKo": "해안선 리조트 (서동 · 중앙 행정동 · 동동 / 지하~3층)",
            "worldBounds": [[-110, -55], [-385, -185]],
            "floors": ["Underground", "Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "서동(W101~W327), 중앙 행정동(영화관/극장/지하), 동동(E101~E328) 및 서동 지하 수영장 미궁 트랜짓",
        },
        {
            "id": "weather-pier-cottages",
            "nameEn": "Cottages & Pier Office",
            "nameKo": "코티지(별장) & 부두(피어) 사무실",
            "worldBounds": [[-120, 460], [-420, 120]],
            "floors": ["Ground Level", "2nd Floor"],
            "descriptionKo": "코티지 2채 및 부두(피어) 2층 금고·서류 캐비닛 사무실",
        },
    ],
    "reserve": [
        {
            "id": "command-bunkers",
            "nameEn": "Central Pawn / Bishop / King & Underground Command Bunker",
            "nameKo": "중앙 건물군(폰·비숍·킹 1~5층) & 지하 사령부 벙커",
            "worldBounds": [[-15, 130], [-185, -55]],
            "floors": ["Bunkers", "Ground Level", "2nd Floor", "3rd Floor", "4th Floor", "5th Floor"],
            "descriptionKo": "화이트/블랙 폰·비숍·킹 지상 1~5층(RB-KSM, RB-SMP, RB-VO, RB-BK, RB-ORB 등) 및 지하 사령부 전력실",
        },
        {
            "id": "d2-tunnels",
            "nameEn": "Dome (Queen) & D-2 Underground Tunnels",
            "nameKo": "돔(퀸) & D-2 지하 터널 구간",
            "worldBounds": [[25, 205], [-130, 115]],
            "floors": ["Bunkers", "Ground Level", "2nd Floor", "3rd Floor", "4th Floor"],
            "descriptionKo": "기상관측소 돔 1~4층(RB-KORL, RB-RLSA) 및 지하 서버실 → D-2 탈출구 터널",
        },
        {
            "id": "knights-storage",
            "nameEn": "White/Black Knight & Hermetic Storage Bunkers",
            "nameKo": "화이트/블랙 나이트(정비동) & 헤르메틱 지하 창고",
            "worldBounds": [[135, 20], [-10, -210]],
            "floors": ["Bunkers", "Ground Level", "2nd Floor", "3rd Floor", "4th Floor"],
            "descriptionKo": "정비동(RB-ST, RB-MP 시리즈) 1~4층 및 헤르메틱 도어 지하 식량/군수 창고(RB-PSP/PSV)",
        },
    ],
    "streets-of-tarkov": [
        {
            "id": "lexos",
            "nameEn": "LexOs Car Dealership",
            "nameKo": "렉소스(LexOs) 자동차 대리점",
            "worldBounds": [[105, 135], [-25, -5]],
            "floors": ["Ground Level", "2nd Floor"],
            "descriptionKo": "보스 카반 거점, 내부 전시장·컨테이너·정비동 및 Aspect 사무실",
        },
        {
            "id": "concordia",
            "nameEn": "Concordia Apartments & Underground Parking",
            "nameKo": "콩코르디아 아파트 & 지하주차장",
            "worldBounds": [[280, 425], [140, 315]],
            "floors": ["Underground", "Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "콩코르디아 8·34·63·64호실 및 지하주차장 보안실(Conc sec.)",
        },
        {
            "id": "chek-pinewood-mall",
            "nameEn": "Chekannaya 15 / Pinewood Hotel / Klimov Mall",
            "nameKo": "체카나야 15 · 파인우드 호텔 · 클리모프 쇼핑몰",
            "worldBounds": [[15, 260], [-230, -140]],
            "floors": ["Underground", "Ground Level", "2nd Floor", "3rd Floor", "4th Floor", "5th Floor"],
            "descriptionKo": "타르코프 시내 서·중부 핵심 다층 실내 건물 밀집 구역",
        },
    ],
    "factory": [
        {
            "id": "factory-complex",
            "nameEn": "Factory Main Hall, 3-Story Office & Underground Tunnels",
            "nameKo": "공장 전체 실내 (지하 터널 · 1층 메인홀 · 2~3층 사무실)",
            "worldBounds": [[77, -64.5], [-65.5, 67.4]],
            "floors": ["Tunnels", "Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "리워크 공장 전 구역 — 지하 터널, 1층 메인/메드텐트/사일로, 2층 라커/샤워실, 3층 오피스(잠긴 방·브리치 방)",
        },
    ],
    "ground-zero": [
        {
            "id": "terragroup-gz",
            "nameEn": "TerraGroup Lab Building",
            "nameKo": "테라그룹 연구소 건물 (1~2층)",
            "worldBounds": [[40, 95], [-65, -20]],
            "floors": ["Ground Level", "2nd Floor"],
            "descriptionKo": "Saving the Mole 퀘스트 과학자 방(2층) 및 1층 로비·보안실",
        },
        {
            "id": "gz-garage",
            "nameEn": "Underground Garage & Underpass",
            "nameKo": "지하주차장 & 지하차도",
            "worldBounds": [[145, 195], [40, -105]],
            "floors": ["Garage", "Ground Level"],
            "descriptionKo": "지하 유틸리티 방, 차량·시체 파밍 및 안전 우회 통로",
        },
        {
            "id": "empire-capital",
            "nameEn": "Empire & Capital Insight (MG / AGL 2F Rooms)",
            "nameKo": "엠파이어 & 캐피탈 인사이트 (중기관총·유탄발사기 2층)",
            "worldBounds": [[195, 290], [65, 145]],
            "floors": ["Ground Level", "2nd Floor", "3rd Floor"],
            "descriptionKo": "Shooting Cans 퀘스트 거치형 중기관총·자동유탄발사기 실내 위치",
        },
    ],
    "the-lab": [
        {
            "id": "the-lab-facility",
            "nameEn": "TerraGroup Labs (Technical B1 + 1F + 2F)",
            "nameKo": "테라그룹 연구소 전체 (지하 설비층 · 1층 · 2층)",
            "worldBounds": [[-80, -477], [-287, -193]],
            "floors": ["Technical", "Ground Level", "Second Level"],
            "descriptionKo": "전 구역 실내. 6종 컬러 키카드 방, 관리자실, 거주 구역(Residential Unit), 지하 펌프/하수구/엘리베이터",
        },
    ],
    "the-labyrinth": [
        {
            "id": "labyrinth-complex",
            "nameEn": "The Labyrinth Underground Facility",
            "nameKo": "미궁 지하 시설 전체",
            "worldBounds": [[-52, -37], [53, 76]],
            "floors": ["Ground Level"],
            "descriptionKo": "전 구역 실내 지하 시설. 5개 스폰 퍼즐 방, 관찰실·고문실·시체실·중앙 연구실",
        },
    ],
    "icebreaker": [
        {
            "id": "icebreaker-vessel",
            "nameEn": "Nuclear Icebreaker Vessel (16 Interior Decks)",
            "nameKo": "원자력 쇄빙선 선체 전체 (16개 갑판/층)",
            "worldBounds": [[77, -64.5], [-65.5, 67.4]],
            "floors": [
                "Control Room", "Engine Room", "Engine Room (upper)",
                "Fuel Pumps (lower)", "Fuel Pumps", "Storage/Security",
                "Infirmary", "Helipad", "Gym/Canteen",
                "Accommodation (lower)", "Accommodation (mid)", "Accommodation (upper)",
                "Officers' Deck", "Stairs (blocked)", "Bridge", "Bridge Roof",
            ],
            "descriptionKo": "제어실(00)부터 함교 옥상(15)까지 수직 16개 갑판 전체가 실내/선박 구조로 구성",
        },
    ],
    "lighthouse": [
        {
            "id": "water-treatment",
            "nameEn": "Water Treatment Plant (Buildings 1, 2, 3)",
            "nameKo": "정수장 단지 (1동 · 2동 · 3동 내부 및 옥상)",
            "worldBounds": [[250, -50], [-250, -680]],
            "floors": ["Ground Level"],
            "descriptionKo": "로그 본거지 정수장 1·2·3동 창고/사무실 내부 및 옥상 중화기 거점",
        },
        {
            "id": "chalets",
            "nameEn": "Upper & Lower Chalets",
            "nameKo": "상단 & 하단 샬레(별장)",
            "worldBounds": [[-10, 410], [-230, 80]],
            "floors": ["Ground Level"],
            "descriptionKo": "UseC 금고·서류 방 및 보스/퀘스트 실내 구역",
        },
        {
            "id": "lighthouse-island",
            "nameEn": "Lighthouse Peninsula (Lightkeeper Island)",
            "nameKo": "등대섬 (등대지기 구역 · 레이더 기지)",
            "worldBounds": [[490, 720], [180, 350]],
            "floors": ["Ground Level"],
            "descriptionKo": "등대지기 은신처, 레이더 명령실, 막사·컨퍼런스 룸",
        },
    ],
    "terminal": [
        {
            "id": "terminal-facility",
            "nameEn": "Terminal Port Facility (Ground + 1F)",
            "nameKo": "터미널 항만 시설 (지상 · 1층 내부)",
            "worldBounds": [[463, -580], [-433, 475]],
            "floors": ["Ground Level"],
            "descriptionKo": "1.0 엔딩 최종 구역. SVG Ground_Level + First_Floor 내부 벽체 및 계단 포함",
        },
    ],
    "woods": [
        {
            "id": "sawmill-bunkers",
            "nameEn": "Sawmill Cabins & ZB-014 / ZB-016 Bunkers",
            "nameKo": "제재소 숙소(1~3번 캐빈) & 지하 벙커(ZB-014·ZB-016)",
            "worldBounds": [[120, 150], [-220, -180]],
            "floors": ["Ground Level"],
            "descriptionKo": "제재소 창고·숙소 3동(슈트르만 보관함) 및 인근 지하 벙커",
        },
    ],
}

FLOOR_KO_NAMES = {
    "Ground Level": "지상 / 1층",
    "Underground": "지하",
    "Basement": "지하",
    "Tunnels": "지하 터널",
    "Garage": "지하 주차장",
    "Bunkers": "지하 벙커",
    "Technical": "지하 설비층 (B1)",
    "Second Level": "2층",
    "2nd Floor": "2층",
    "3rd Floor": "3층",
    "4th Floor": "4층",
    "5th Floor": "5층",
    "Control Room": "00. 제어실 (-3)",
    "Engine Room": "01. 엔진룸 (-2)",
    "Engine Room (upper)": "02. 엔진룸 상층",
    "Fuel Pumps (lower)": "03. 연료펌프 하층",
    "Fuel Pumps": "04. 연료펌프 (-1)",
    "Storage/Security": "05. 창고/보안실 (0)",
    "Infirmary": "06. 의무실 (1)",
    "Helipad": "07. 헬기장 (2)",
    "Gym/Canteen": "08. 체력단련실/식당 (3)",
    "Accommodation (lower)": "09. 선원숙소 하층 (4)",
    "Accommodation (mid)": "10. 선원숙소 중층 (5)",
    "Accommodation (upper)": "11. 선원숙소 상층 (6)",
    "Officers' Deck": "12. 장교 갑판 (7)",
    "Stairs (blocked)": "13. 계단(차단) (8)",
    "Bridge": "14. 함교 (9)",
    "Bridge Roof": "15. 함교 옥상 (10)",
}

# Interchange special floor display labels (since Ground_Level is Garage & First_Floor is Mall 1F)
INTERCHANGE_FLOOR_KO = {
    "Ground Level": "지하주차장 & 외부 (Garage)",
    "2nd Floor": "몰 1층 (ULTRA 1F — IDEA·OLI·Goshan·KIBA)",
    "3rd Floor": "몰 2층 (ULTRA 2F — Techlight·Ultra Med)",
}


def parse_svg_group_meta(svg_path: Path) -> list[dict[str, Any]]:
    root = ET.fromstring(svg_path.read_text(encoding="utf-8"))
    groups = []
    for child in root:
        if child.tag.split("}")[-1] == "g" and child.attrib.get("id"):
            groups.append({
                "id": child.attrib["id"],
                "keepWithGroup": child.attrib.get("data-keep-with-group"),
                "elementCount": len(list(child.iter())),
            })
    return groups


def resolve_label_floor(lbl: dict[str, Any], cal: dict[str, Any]) -> str:
    top = lbl.get("top")
    bottom = lbl.get("bottom")
    pos = lbl.get("position")
    if top is None and bottom is None:
        return "Ground Level"
    hi = float(top) if top is not None else float(bottom)
    lo = float(bottom) if bottom is not None else float(top)
    mid = (hi + lo) / 2.0
    for layer in cal.get("layers", []):
        for ext in layer.get("extents") or []:
            hmin, hmax = ext["height"][0], ext["height"][1]
            if mid >= hmin and mid < hmax:
                if ext.get("bounds") and pos:
                    if any(point_in_world_bounds(pos[0], pos[1], b) for b in ext["bounds"]):
                        return layer["name"]
                else:
                    return layer["name"]
    return "Ground Level"


def main() -> None:
    reuse_existing = "--reuse" in sys.argv
    maps_cfg = json.loads((DATA_DIR / "maps" / "maps_config.json").read_text(encoding="utf-8"))
    maps_poi = json.loads((DATA_DIR / "maps" / "maps_poi.json").read_text(encoding="utf-8"))
    tasks = json.loads((DATA_DIR / "quests" / "tasks.json").read_text(encoding="utf-8"))

    # 1. Stitch remaining multi-floor raster maps
    print("[1/3] Stitching multi-floor coordinate-calibrated raster maps (Customs 0.16, Reserve, Factory, Ground Zero)...")
    new_rasters_by_map: dict[str, list[dict[str, Any]]] = {}
    for map_key, layer_name, fn, z, ts, txr, tyr, is_overlay, url in MULTI_FLOOR_RASTER_TARGETS:
        out_path = RASTER_DIR / fn
        meta = stitch_tile_layer(
            url, z, ts, txr, tyr, out_path,
            transparent_bg=is_overlay, reuse_existing=reuse_existing,
        )
        if meta:
            meta["layerName"] = layer_name
            meta["tilePath"] = url
            new_rasters_by_map.setdefault(map_key, []).append(meta)
            print(f"    {fn:32s} {meta['widthPx']}x{meta['heightPx']} ({meta['sizeBytes']//1024:>4d} KB, overlay={is_overlay})")

    # Merge newly stitched raster layers into maps_config.json without duplicates
    for map_key, rlist in new_rasters_by_map.items():
        cal = maps_cfg[map_key]["calibration"]
        existing_by_file = {r["file"]: r for r in cal.get("rasterLayers", [])}
        for r in rlist:
            existing_by_file[r["file"]] = r
        cal["rasterLayers"] = list(existing_by_file.values())

    # Also enrich maps_config.json with svgGroupMeta (including keepWithGroup!)
    for map_key, m in maps_cfg.items():
        cal = m.get("calibration")
        if cal and cal.get("localSvgPath"):
            svg_file = ROOT / cal["localSvgPath"]
            if svg_file.exists():
                cal["svgGroupMeta"] = parse_svg_group_meta(svg_file)

    (DATA_DIR / "maps" / "maps_config.json").write_text(
        json.dumps(maps_cfg, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    # 2. Download dedicated 2D/3D interior reference maps
    print("[2/3] Downloading dedicated building interior cutaway & schematic reference maps...")
    INTERIORS_IMG_DIR.mkdir(parents=True, exist_ok=True)
    ref_maps_by_map: dict[str, list[dict[str, Any]]] = {}

    def dl_ref(spec: dict[str, Any]) -> dict[str, Any] | None:
        out_path = INTERIORS_IMG_DIR / spec["filename"]
        if not (reuse_existing and out_path.exists()):
            url = f"{TARKOV_DEV_PUBLIC_MAPS}/{spec['filename']}"
            r = SESSION.get(url, timeout=30)
            if r.status_code != 200:
                print(f"    [WARN] Failed {spec['filename']}: HTTP {r.status_code}")
                return None
            out_path.write_bytes(r.content)
        with Image.open(out_path) as im:
            w, h = im.size
        rec = dict(spec)
        rec["file"] = str(out_path.relative_to(ROOT))
        rec["widthPx"] = w
        rec["heightPx"] = h
        rec["sizeBytes"] = out_path.stat().st_size
        return rec

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for res in ex.map(dl_ref, INTERIOR_REFERENCE_MAPS):
            if res:
                ref_maps_by_map.setdefault(res["mapKey"], []).append(res)
                print(f"    Saved {res['filename']:26s} {res['widthPx']:4d}x{res['heightPx']:4d} ({res['sizeBytes']//1024:>4d} KB) [{res['mapKey']}]")

    # 3. Build unified data/maps/interiors.json across ALL 13 canonical maps
    print("[3/3] Compiling unified data/maps/interiors.json for all 13 maps...")

    # Pre-count quest markers per (mapKey, floorName)
    quest_floor_counts: dict[tuple[str, str], int] = {}
    for t in tasks:
        for o in t["objectives"]:
            for c in o["coordinates"]:
                mk = c["canonicalMapKey"]
                for fl in c.get("floor", ["Ground Level"]):
                    quest_floor_counts[(mk, fl)] = quest_floor_counts.get((mk, fl), 0) + 1

    interiors_out: dict[str, Any] = {
        "generatedAtUtc": dt.datetime.now(dt.timezone.utc).isoformat(),
        "maps": {},
    }

    for map_key, m in sorted(maps_cfg.items()):
        if m.get("isVariant"):
            continue
        cal = m.get("calibration") or {}
        poi = maps_poi.get(map_key) or {}
        svg_groups = cal.get("svgGroupMeta") or []
        base_svg_layer = cal.get("svgLayer")
        keep_with_base = [
            g["id"] for g in svg_groups
            if g["id"] == base_svg_layer or (base_svg_layer and g.get("keepWithGroup") == base_svg_layer)
        ]

        # Build raster lookup by layerName
        raster_by_layer: dict[str, dict[str, Any]] = {}
        for rl in cal.get("rasterLayers", []):
            lname = rl.get("layerName", "")
            # Normalize "Ground Level (0.16 Rework)" -> "Ground Level", "1st Floor" -> "Ground Level"
            if lname.startswith("Ground Level") or lname in ("1st Floor", "Main"):
                raster_by_layer["Ground Level"] = rl
            else:
                raster_by_layer[lname] = rl

        # Build unified floorLayers list
        floor_layers: list[dict[str, Any]] = []
        floor_ko_table = INTERCHANGE_FLOOR_KO if map_key == "interchange" else FLOOR_KO_NAMES

        if map_key == "icebreaker":
            # Icebreaker uses 16 ordered ship decks directly
            for idx, l in enumerate(cal.get("layers", [])):
                lname = l["name"]
                rl = raster_by_layer.get(lname)
                floor_layers.append({
                    "id": re.sub(r"[^a-z0-9]+", "-", lname.lower()).strip("-"),
                    "nameEn": lname,
                    "nameKo": floor_ko_table.get(lname, lname),
                    "isBase": bool(l.get("show")),
                    "svgShowGroups": [],
                    "svgDimBase": False,
                    "rasterFile": rl["file"] if rl else None,
                    "rasterIsOverlay": False,
                    "tilePath": l.get("tilePath"),
                    "extents": l.get("extents", []),
                    "questMarkerCount": quest_floor_counts.get((map_key, lname), 0),
                })
        else:
            # Separate underground layers, base Ground Level, and upper floors
            underground_layers = []
            upper_layers = []
            for l in cal.get("layers", []):
                lname = l["name"]
                if any(k in lname.lower() for k in ("under", "tunnel", "garage", "bunker", "technical", "basement")):
                    underground_layers.append(l)
                else:
                    upper_layers.append(l)

            def make_overlay_floor(l: dict[str, Any]) -> dict[str, Any]:
                lname = l["name"]
                rl = raster_by_layer.get(lname)
                svg_l = l.get("svgLayer")
                return {
                    "id": re.sub(r"[^a-z0-9]+", "-", lname.lower()).strip("-"),
                    "nameEn": lname,
                    "nameKo": floor_ko_table.get(lname, lname),
                    "isBase": False,
                    "svgShowGroups": [svg_l] if svg_l else [],
                    "svgDimBase": bool(svg_l),
                    "rasterFile": rl["file"] if rl else None,
                    "rasterIsOverlay": bool(rl and rl.get("isOverlay")),
                    "tilePath": l.get("tilePath"),
                    "extents": l.get("extents", []),
                    "questMarkerCount": quest_floor_counts.get((map_key, lname), 0),
                }

            for l in underground_layers:
                floor_layers.append(make_overlay_floor(l))

            base_rl = raster_by_layer.get("Ground Level")
            floor_layers.append({
                "id": "ground-level",
                "nameEn": "Ground Level",
                "nameKo": floor_ko_table.get("Ground Level", "지상 / 1층"),
                "isBase": True,
                "svgShowGroups": keep_with_base,
                "svgDimBase": False,
                "rasterFile": base_rl["file"] if base_rl else None,
                "rasterIsOverlay": False,
                "tilePath": cal.get("tilePath"),
                "heightRange": cal.get("heightRange"),
                "questMarkerCount": quest_floor_counts.get((map_key, "Ground Level"), 0),
            })

            for l in upper_layers:
                floor_layers.append(make_overlay_floor(l))

        # Project all interior labels & locked rooms per floor
        labels_enriched = []
        for lbl in cal.get("labels", []):
            pos = lbl.get("position")
            if not pos:
                continue
            fl = resolve_label_floor(lbl, cal)
            labels_enriched.append({
                "text": lbl["text"],
                "floor": fl,
                "worldXZ": pos,
                "top": lbl.get("top"),
                "bottom": lbl.get("bottom"),
                "rotation": lbl.get("rotation", 0),
                "size": lbl.get("size"),
                "projected": project_xz(pos[0], pos[1], cal),
            })

        locks_list = poi.get("locks", [])

        # Attach label/lock counts onto each floor
        for fl in floor_layers:
            fname = fl["nameEn"]
            fl["labelCount"] = sum(1 for x in labels_enriched if x["floor"] == fname)
            fl["lockedRoomCount"] = sum(1 for lk in locks_list if fname in (lk.get("floor") or []))

        # Enrich major buildings with projected zoom boxes, rooms, labels, and linked reference maps
        ref_maps = ref_maps_by_map.get(map_key, [])
        buildings_out = []
        for b in CURATED_BUILDINGS.get(map_key, []):
            wb = b["worldBounds"]
            b_labels = [
                x for x in labels_enriched
                if point_in_world_bounds(x["worldXZ"][0], x["worldXZ"][1], wb, pad=12.0)
            ]
            b_locks = [
                {
                    "keyId": lk["keyId"],
                    "keyShortNameEn": lk["keyShortNameEn"],
                    "keyNameEn": lk["keyNameEn"],
                    "keyNameKo": lk["keyNameKo"],
                    "lockType": lk["lockType"],
                    "needsPower": lk["needsPower"],
                    "floor": lk["floor"],
                    "world": lk["world"],
                    "projected": lk["projected"],
                }
                for lk in locks_list
                if point_in_world_bounds(lk["world"]["x"], lk["world"]["z"], wb, pad=12.0)
            ]
            linked_refs = [rm["id"] for rm in ref_maps if b["id"] in rm.get("coversBuildings", [])]
            buildings_out.append({
                "id": b["id"],
                "nameEn": b["nameEn"],
                "nameKo": b["nameKo"],
                "descriptionKo": b["descriptionKo"],
                "floors": b["floors"],
                "worldBounds": wb,
                "projectedBounds": project_world_bounds(wb, cal),
                "linkedReferenceMapIds": linked_refs,
                "labelCount": len(b_labels),
                "lockedRoomCount": len(b_locks),
                "labels": b_labels,
                "lockedRooms": b_locks,
            })

        interiors_out["maps"][map_key] = {
            "id": m["id"],
            "nameEn": m["nameEn"],
            "nameKo": m["nameKo"],
            "hasSvgFloors": any(len(fl["svgShowGroups"]) > 0 for fl in floor_layers if not fl["isBase"]),
            "hasRasterFloors": any(fl["rasterFile"] is not None for fl in floor_layers if not fl["isBase"]),
            "floorCount": len(floor_layers),
            "floorLayers": floor_layers,
            "buildingCount": len(buildings_out),
            "buildings": buildings_out,
            "referenceMaps": ref_maps,
            "totalLabels": len(labels_enriched),
            "totalLockedRooms": len(locks_list),
        }

    out_path = DATA_DIR / "maps" / "interiors.json"
    out_path.write_text(json.dumps(interiors_out, ensure_ascii=False, indent=2), encoding="utf-8")

    # Update manifest.json with interior metrics
    manifest_path = DATA_DIR / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["summary"]["stitchedRasterFiles"] = len(list(RASTER_DIR.glob("*.png")))
    manifest["summary"]["interiorReferenceMaps"] = len(list(INTERIORS_IMG_DIR.glob("*.jpg")))
    manifest["summary"]["documentedBuildings"] = sum(
        v["buildingCount"] for v in interiors_out["maps"].values()
    )
    manifest["summary"]["totalFloorLayers"] = sum(
        v["floorCount"] for v in interiors_out["maps"].values()
    )
    manifest["summary"]["totalInteriorLabels"] = sum(
        v["totalLabels"] for v in interiors_out["maps"].values()
    )
    manifest["summary"]["totalLockedRoomMarkers"] = sum(
        v["totalLockedRooms"] for v in interiors_out["maps"].values()
    )
    manifest_path.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8")

    print("\n=== INTERIOR COLLECTION COMPLETE ===")
    print(json.dumps({
        k: manifest["summary"][k] for k in (
            "svgMapFiles", "stitchedRasterFiles", "interiorReferenceMaps",
            "totalFloorLayers", "documentedBuildings",
            "totalInteriorLabels", "totalLockedRoomMarkers",
        )
    }, indent=2))


if __name__ == "__main__":
    main()
