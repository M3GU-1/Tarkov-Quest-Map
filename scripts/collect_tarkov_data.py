#!/usr/bin/env python3
"""
Escape From Tarkov — Latest Map, Quest Line & Coordinate Data Collector

Sources:
  1. tarkov.dev static JSON API (https://json.tarkov.dev/) — Tasks (regular/pvp-season/pve),
     Maps, POIs (extracts/transits/locks/switches/hazards/bosses), Traders, Items (EN + KO).
  2. the-hideout/tarkov-dev (src/data/maps.json) — Exact Unity-to-Map coordinate calibration
     (bounds, svgBounds, transform, coordinateRotation, multi-floor height extents, labels).
  3. the-hideout/tarkov-dev-svg-maps (CC BY-NC-SA 4.0) — Layered vector SVG maps.
  4. assets.tarkov.dev tile CDN — High-resolution stitched raster maps for tile-only maps
     (The Lab v4, The Labyrinth, Icebreaker) and latest rework maps (Customs 0.16, Woods 0.16).
  5. Official EFT Fandom Wiki API — 1.0+ Main Story Chapters (10 chapters).
"""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import io
import json
import math
import os
import re
import sys
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import requests
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "data"
SVG_DIR = DATA_DIR / "maps" / "svg"
RASTER_DIR = DATA_DIR / "maps" / "raster"
QUESTS_DIR = DATA_DIR / "quests"

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "tarkovQuestMap-collector/1.0 (https://github.com/the-hideout/tarkov-dev consumer)",
    "Accept": "application/json, */*",
})

JSON_API = "https://json.tarkov.dev"
SVG_RAW_BASE = "https://raw.githubusercontent.com/the-hideout/tarkov-dev-svg-maps/main"
TARKOV_DEV_MAPS_JSON = "https://raw.githubusercontent.com/the-hideout/tarkov-dev/main/src/data/maps.json"
WIKI_API = "https://escapefromtarkov.fandom.com/api.php"

SVG_FILES = [
    "Customs.svg",
    "Factory.svg",
    "GroundZero.svg",
    "Interchange.svg",
    "Labs.svg",
    "Lighthouse.svg",
    "Reserve.svg",
    "Shoreline.svg",
    "StreetsOfTarkov.svg",
    "Terminal.svg",
    "Woods.svg",
]

STORY_CHAPTER_TITLES = [
    "Tour",
    "Falling Skies",
    "They Are Already Here",
    "Batya",
    "Accidental Witness",
    "Blue Fire",
    "The Unheard",
    "The Labyrinth (story chapter)",
    "The Ticket",
    "Boreas",
]

# Known Korean names for the 10 EFT 1.0+ Story Chapters (display helper)
STORY_CHAPTER_KO = {
    "Tour": "투어 (Tour)",
    "Falling Skies": "추락하는 하늘 (Falling Skies)",
    "They Are Already Here": "그들은 이미 여기 있다 (They Are Already Here)",
    "Batya": "바탸 (Batya)",
    "Accidental Witness": "우연한 목격자 (Accidental Witness)",
    "Blue Fire": "푸른 불꽃 (Blue Fire)",
    "The Unheard": "언허드 (The Unheard)",
    "The Labyrinth (story chapter)": "미궁 (The Labyrinth)",
    "The Ticket": "티켓 (The Ticket)",
    "Boreas": "보레아스 (Boreas)",
}

# Map canonical interactive map key for variant map normalizedNames
VARIANT_TO_CANONICAL = {
    "night-factory": "factory",
    "infected-factory": "factory",
    "ground-zero-21": "ground-zero",
    "ground-zero-tutorial": "ground-zero",
    "the-lab-dark": "the-lab",
    "infected-lab": "the-lab",
}


def fetch_json(url: str, timeout: int = 30) -> Any:
    resp = SESSION.get(url, timeout=timeout)
    resp.raise_for_status()
    return resp.json()


def fetch_bytes(url: str, timeout: int = 30) -> bytes:
    resp = SESSION.get(url, timeout=timeout)
    resp.raise_for_status()
    return resp.content


# ---------------------------------------------------------------------------
# Coordinate Math (verified verbatim against the-hideout/tarkov-dev map/index.jsx)
# ---------------------------------------------------------------------------

def apply_rotation(x: float, z: float, rotation_deg: float) -> tuple[float, float]:
    """Rotate Unity (x=lng, z=lat) by coordinateRotation degrees."""
    if not rotation_deg or (x == 0 and z == 0):
        return x, z
    rad = math.radians(rotation_deg)
    c = math.cos(rad)
    s = math.sin(rad)
    return x * c - z * s, x * s + z * c


def world_to_tile_px_z0(x: float, z: float, transform: list[float], rotation_deg: float) -> tuple[float, float]:
    """Convert Unity world (x, z) to Leaflet pixel coordinates at zoom=0."""
    rx, rz = apply_rotation(x, z, rotation_deg)
    sx = transform[0]
    mx = transform[1]
    sy = -transform[2]
    my = transform[3]
    return sx * rx + mx, sy * rz + my


def compute_bounds_box_z0(
    bounds: list[list[float]],
    transform: list[float],
    rotation_deg: float,
) -> dict[str, float]:
    """Compute exact zoom-0 pixel bounding box matching Leaflet L.ImageOverlay / L.SVGOverlay."""
    x0, z0 = bounds[0][0], bounds[0][1]
    x1, z1 = bounds[1][0], bounds[1][1]
    corners = [(x0, z0), (x0, z1), (x1, z0), (x1, z1)]
    pts = [world_to_tile_px_z0(cx, cz, transform, rotation_deg) for cx, cz in corners]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return {
        "minX": min(xs),
        "maxX": max(xs),
        "minY": min(ys),
        "maxY": max(ys),
        "width": max(xs) - min(xs),
        "height": max(ys) - min(ys),
    }


def project_world_point(
    pos: dict[str, float],
    cfg: dict[str, Any] | None,
) -> dict[str, Any] | None:
    """Project Unity {x, y, z} into tilePxZ0, normalized [0..1] map coords, and SVG viewBox coords."""
    if not cfg or not cfg.get("transform") or not cfg.get("bounds"):
        return None
    x = float(pos["x"])
    z = float(pos["z"])
    transform = cfg["transform"]
    rot = cfg.get("coordinateRotation", 0) or 0
    px, py = world_to_tile_px_z0(x, z, transform, rot)

    ref_bounds = cfg.get("svgBounds") or cfg["bounds"]
    box = compute_bounds_box_z0(ref_bounds, transform, rot)
    norm_x = (px - box["minX"]) / box["width"] if box["width"] else 0.0
    norm_y = (py - box["minY"]) / box["height"] if box["height"] else 0.0

    # Also compute normalized coords relative to tile/main bounds (differs only for Reserve svgBounds vs bounds)
    tile_box = compute_bounds_box_z0(cfg["bounds"], transform, rot)
    tile_norm_x = (px - tile_box["minX"]) / tile_box["width"] if tile_box["width"] else 0.0
    tile_norm_y = (py - tile_box["minY"]) / tile_box["height"] if tile_box["height"] else 0.0

    result: dict[str, Any] = {
        "tilePxZ0": [round(px, 4), round(py, 4)],
        "normX": round(norm_x, 6),
        "normY": round(norm_y, 6),
        "boundsNormX": round(tile_norm_x, 6),
        "boundsNormY": round(tile_norm_y, 6),
        "inBounds": (0.0 <= tile_norm_x <= 1.0 and 0.0 <= tile_norm_y <= 1.0),
    }

    vb = cfg.get("svgViewBox")
    if vb:
        svg_x = vb["x"] + norm_x * vb["width"]
        svg_y = vb["y"] + norm_y * vb["height"]
        result["svgX"] = round(svg_x, 3)
        result["svgY"] = round(svg_y, 3)

    return result


def point_in_rect_xz(x: float, z: float, bounds_pair: list[Any]) -> bool:
    bx0, bz0 = bounds_pair[0][0], bounds_pair[0][1]
    bx1, bz1 = bounds_pair[1][0], bounds_pair[1][1]
    return min(bx0, bx1) <= x <= max(bx0, bx1) and min(bz0, bz1) <= z <= max(bz0, bz1)


def resolve_floor_layers(
    pos: dict[str, float],
    cfg: dict[str, Any] | None,
    top: float | None = None,
    bottom: float | None = None,
) -> list[str]:
    """Match a 3D point/volume to floor layer names using tarkov.dev's exact extents logic."""
    if not cfg:
        return ["Ground"]
    y = float(pos.get("y", 0.0))
    x = float(pos.get("x", 0.0))
    z = float(pos.get("z", 0.0))
    hi = float(top) if top is not None else y
    lo = float(bottom) if bottom is not None else y

    matched_overlays: list[str] = []
    full_bounded_overlay = False
    for layer in cfg.get("layers", []):
        extents = layer.get("extents") or []
        for ext in extents:
            hmin, hmax = ext["height"][0], ext["height"][1]
            if hi >= hmin and lo < hmax:
                is_full = (lo >= hmin and hi <= hmax)
                ext_bounds = ext.get("bounds")
                if ext_bounds:
                    if any(point_in_rect_xz(x, z, b) for b in ext_bounds):
                        if layer["name"] not in matched_overlays:
                            matched_overlays.append(layer["name"])
                        if is_full:
                            full_bounded_overlay = True
                else:
                    if layer["name"] not in matched_overlays:
                        matched_overlays.append(layer["name"])

    if matched_overlays:
        return matched_overlays

    hr = cfg.get("heightRange")
    if hr and not full_bounded_overlay:
        if hi >= hr[0] and lo < hr[1]:
            return ["Ground Level"]

    return ["Ground Level"]


# ---------------------------------------------------------------------------
# Step 1: Collect SVG Maps & Parse Metadata
# ---------------------------------------------------------------------------

def collect_svg_maps() -> dict[str, dict[str, Any]]:
    SVG_DIR.mkdir(parents=True, exist_ok=True)
    print("[1/6] Downloading SVG maps from the-hideout/tarkov-dev-svg-maps...")
    svg_meta: dict[str, dict[str, Any]] = {}

    for extra in ["style_common.css", "LICENSE.md", "README.md"]:
        data = fetch_bytes(f"{SVG_RAW_BASE}/{extra}")
        (SVG_DIR / extra).write_bytes(data)

    def dl_svg(fn: str) -> tuple[str, bytes]:
        return fn, fetch_bytes(f"{SVG_RAW_BASE}/{fn}")

    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as ex:
        for fn, content in ex.map(dl_svg, SVG_FILES):
            out_path = SVG_DIR / fn
            out_path.write_bytes(content)

            # Parse viewBox and top-level <g id="..."> layer groups
            root = ET.fromstring(content)
            vb_str = root.attrib.get("viewBox", "")
            vb_parts = [float(v) for v in re.split(r"[\s,]+", vb_str.strip()) if v]
            vb = None
            if len(vb_parts) == 4:
                vb = {
                    "x": vb_parts[0],
                    "y": vb_parts[1],
                    "width": vb_parts[2],
                    "height": vb_parts[3],
                }
            layers = []
            for child in root:
                tag = child.tag.split("}")[-1]
                gid = child.attrib.get("id")
                if tag == "g" and gid:
                    layers.append(gid)
            svg_meta[fn] = {
                "file": f"data/maps/svg/{fn}",
                "sizeBytes": len(content),
                "viewBox": vb,
                "svgGroups": layers,
            }
            print(f"    Saved {fn:22s} ({len(content):>7,d} B) viewBox={vb_str} groups={layers}")

    return svg_meta


# ---------------------------------------------------------------------------
# Step 2: Stitch High-Resolution Local Raster Maps for Tile-Only & 0.16 Rework Maps
# ---------------------------------------------------------------------------

def stitch_tile_layer(
    tile_template: str,
    zoom: int,
    tile_size: int,
    tx_range: tuple[int, int],
    ty_range: tuple[int, int],
    out_file: Path,
) -> dict[str, Any] | None:
    """Download a grid of Leaflet tiles and stitch into a single crisp PNG."""
    x0, x1 = tx_range
    y0, y1 = ty_range
    cols = x1 - x0 + 1
    rows = y1 - y0 + 1
    canvas = Image.new("RGBA", (cols * tile_size, rows * tile_size), (14, 18, 24, 255))

    coords = [(tx, ty) for tx in range(x0, x1 + 1) for ty in range(y0, y1 + 1)]
    found_tiles = 0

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
                    tile_img = Image.open(io.BytesIO(raw)).convert("RGBA")
                    canvas.paste(tile_img, ((tx - x0) * tile_size, (ty - y0) * tile_size), tile_img)
                    found_tiles += 1
                except Exception:
                    pass

    if found_tiles == 0:
        return None

    out_file.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out_file, format="PNG", optimize=True)
    scale = 2 ** zoom
    return {
        "file": str(out_file.relative_to(ROOT)),
        "zoom": zoom,
        "tileSize": tile_size,
        "widthPx": canvas.width,
        "heightPx": canvas.height,
        "tilesFetched": found_tiles,
        "tilesTotal": len(coords),
        # Exact zoom-0 pixel coordinate origin & span covered by this stitched PNG
        "z0MinX": (x0 * tile_size) / scale,
        "z0MaxX": ((x1 + 1) * tile_size) / scale,
        "z0MinY": (y0 * tile_size) / scale,
        "z0MaxY": ((y1 + 1) * tile_size) / scale,
        "sizeBytes": out_file.stat().st_size,
    }


def collect_raster_maps(
    interactive_cfgs: dict[str, dict[str, Any]],
    reuse_existing: bool = False,
) -> dict[str, list[dict[str, Any]]]:
    """
    Stitch local high-res PNGs for:
      - Tile-only maps without SVG in maps.json: the-lab (3 floors), the-labyrinth (main),
        icebreaker (key decks: Infirmary, Helipad, Engine Room, Bridge, Control Room)
      - Latest Tarkov 0.16 rework tile maps (complementing SVG): customs_0.16 (main), woods_0.16 (main)
    """
    print("[2/6] Stitching high-resolution raster maps for tile-only & 0.16 rework maps...")
    raster_targets: list[tuple[str, str, str, int, int, tuple[int, int], tuple[int, int], str]] = [
        # (mapKey, layerName, filename, zoom, tileSize, txRange, tyRange, tileUrl)
        ("the-lab", "1st Floor", "the-lab_1st.png", 3, 175, (0, 7), (1, 6),
         "https://assets.tarkov.dev/maps/labs_v4/1st/{z}/{x}/{y}.png"),
        ("the-lab", "Second Level", "the-lab_2nd.png", 3, 175, (0, 7), (1, 6),
         "https://assets.tarkov.dev/maps/labs_v4/2nd/{z}/{x}/{y}.png"),
        ("the-lab", "Technical", "the-lab_technical.png", 3, 175, (0, 7), (1, 6),
         "https://assets.tarkov.dev/maps/labs_v4/technical/{z}/{x}/{y}.png"),
        ("the-labyrinth", "Main", "the-labyrinth_main.png", 3, 256, (0, 7), (0, 7),
         "https://assets.tarkov.dev/maps/labyrinth/main/{z}/{x}/{y}.png"),
        ("customs", "Ground Level (0.16 Rework)", "customs_0.16_main.png", 3, 256, (0, 7), (1, 6),
         "https://assets.tarkov.dev/maps/customs_0.16/main/{z}/{x}/{y}.png"),
        ("woods", "Ground Level (0.16 Update)", "woods_0.16_main.png", 3, 256, (0, 7), (0, 7),
         "https://assets.tarkov.dev/maps/woods/main_0.16/{z}/{x}/{y}.png"),
    ]

    # Add Icebreaker primary decks at zoom 2 (4x4 tiles each — fast, crisp 1024x1024)
    ib_cfg = interactive_cfgs.get("icebreaker", {})
    for layer in ib_cfg.get("layers", []):
        tp = layer.get("tilePath")
        if tp:
            slug = re.sub(r"[^a-z0-9]+", "_", layer["name"].lower()).strip("_")
            raster_targets.append((
                "icebreaker", layer["name"], f"icebreaker_{slug}.png",
                2, 256, (0, 3), (0, 3), tp,
            ))

    results: dict[str, list[dict[str, Any]]] = {}
    for map_key, layer_name, fn, z, ts, txr, tyr, url in raster_targets:
        out_path = RASTER_DIR / fn
        if reuse_existing and out_path.exists():
            with Image.open(out_path) as existing:
                w_px, h_px = existing.size
            scale = 2 ** z
            meta = {
                "file": str(out_path.relative_to(ROOT)),
                "zoom": z,
                "tileSize": ts,
                "widthPx": w_px,
                "heightPx": h_px,
                "tilesFetched": (txr[1] - txr[0] + 1) * (tyr[1] - tyr[0] + 1),
                "tilesTotal": (txr[1] - txr[0] + 1) * (tyr[1] - tyr[0] + 1),
                "z0MinX": (txr[0] * ts) / scale,
                "z0MaxX": ((txr[1] + 1) * ts) / scale,
                "z0MinY": (tyr[0] * ts) / scale,
                "z0MaxY": ((tyr[1] + 1) * ts) / scale,
                "sizeBytes": out_path.stat().st_size,
                "layerName": layer_name,
                "tilePath": url,
            }
            results.setdefault(map_key, []).append(meta)
            continue
        meta = stitch_tile_layer(url, z, ts, txr, tyr, out_path)
        if meta:
            meta["layerName"] = layer_name
            meta["tilePath"] = url
            results.setdefault(map_key, []).append(meta)
            print(f"    Stitched {fn:36s} {meta['widthPx']}x{meta['heightPx']} ({meta['tilesFetched']}/{meta['tilesTotal']} tiles, {meta['sizeBytes']//1024}KB)")
        else:
            print(f"    [WARN] No tiles fetched for {fn}")
    return results


# ---------------------------------------------------------------------------
# Step 3: Build Map Calibration Config & POI Dataset
# ---------------------------------------------------------------------------

def build_maps_data(
    svg_meta: dict[str, dict[str, Any]],
    reuse_existing_raster: bool = False,
) -> tuple[dict[str, Any], dict[str, Any], dict[str, Any], dict[str, Any], dict[str, dict[str, str]]]:
    print("[3/6] Fetching tarkov.dev maps calibration, API maps, and POIs (EN + KO)...")
    raw_maps_cfg = fetch_json(TARKOV_DEV_MAPS_JSON)
    api_maps_raw = fetch_json(f"{JSON_API}/regular/maps")["data"]
    maps_en = fetch_json(f"{JSON_API}/regular/maps_en")["data"]
    maps_ko = fetch_json(f"{JSON_API}/regular/maps_ko")["data"]
    items_raw = fetch_json(f"{JSON_API}/regular/items")["data"]["items"]
    items_en = fetch_json(f"{JSON_API}/regular/items_en")["data"]
    items_ko = fetch_json(f"{JSON_API}/regular/items_ko")["data"]

    # Extract interactive calibration configs
    interactive_cfgs: dict[str, dict[str, Any]] = {}
    static_map_variants: dict[str, list[dict[str, Any]]] = {}
    for group in raw_maps_cfg:
        norm = group["normalizedName"]
        for m in group.get("maps", []):
            if m.get("projection") == "interactive":
                cfg = dict(m)
                svg_url = cfg.get("svgPath")
                if svg_url:
                    svg_fn = svg_url.split("/")[-1]
                    if svg_fn in svg_meta:
                        cfg["localSvgPath"] = svg_meta[svg_fn]["file"]
                        cfg["svgViewBox"] = svg_meta[svg_fn]["viewBox"]
                        cfg["svgGroups"] = svg_meta[svg_fn]["svgGroups"]
                elif norm == "the-lab" and "Labs.svg" in svg_meta:
                    cfg["referenceSvgPath"] = svg_meta["Labs.svg"]["file"]
                    cfg["referenceSvgViewBox"] = svg_meta["Labs.svg"]["viewBox"]
                    cfg["referenceSvgGroups"] = svg_meta["Labs.svg"]["svgGroups"]
                if cfg.get("bounds") and cfg.get("transform"):
                    rot = cfg.get("coordinateRotation", 0) or 0
                    cfg["boundsBoxZ0"] = compute_bounds_box_z0(cfg["bounds"], cfg["transform"], rot)
                    if cfg.get("svgBounds"):
                        cfg["svgBoundsBoxZ0"] = compute_bounds_box_z0(cfg["svgBounds"], cfg["transform"], rot)
                interactive_cfgs[norm] = cfg
            else:
                static_map_variants.setdefault(norm, []).append({
                    "key": m.get("key"),
                    "projection": m.get("projection"),
                    "author": m.get("author"),
                    "authorLink": m.get("authorLink"),
                })

    # Stitch raster layers now that interactive_cfgs is parsed
    raster_meta = collect_raster_maps(interactive_cfgs, reuse_existing=reuse_existing_raster)

    # Combine API map info + interactive calibration
    maps_config: dict[str, Any] = {}
    maps_poi: dict[str, Any] = {}
    map_id_to_norm: dict[str, str] = {}
    map_id_to_canonical: dict[str, str] = {}

    for mid, m in api_maps_raw["maps"].items():
        norm = m["normalizedName"]
        canonical = VARIANT_TO_CANONICAL.get(norm, norm)
        map_id_to_norm[mid] = norm
        map_id_to_canonical[mid] = canonical

        name_en = maps_en.get(m["name"], m["name"])
        name_ko = maps_ko.get(m["name"], name_en)
        desc_en = maps_en.get(m.get("description", ""), "")
        desc_ko = maps_ko.get(m.get("description", ""), "")

        cfg = interactive_cfgs.get(canonical)

        entry = {
            "id": mid,
            "normalizedName": norm,
            "canonicalMapKey": canonical,
            "isVariant": norm != canonical,
            "nameEn": name_en,
            "nameKo": name_ko,
            "descriptionEn": desc_en,
            "descriptionKo": desc_ko,
            "wiki": m.get("wiki"),
            "raidDuration": m.get("raidDuration"),
            "players": m.get("players"),
            "enemiesEn": [maps_en.get(e, e) for e in m.get("enemies", [])],
            "enemiesKo": [maps_ko.get(e, maps_en.get(e, e)) for e in m.get("enemies", [])],
            "calibration": None,
            "staticVariants": static_map_variants.get(canonical, []),
        }
        if cfg and norm == canonical:
            entry["calibration"] = {
                "projection": cfg.get("projection"),
                "minZoom": cfg.get("minZoom"),
                "maxZoom": cfg.get("maxZoom"),
                "tileSize": cfg.get("tileSize", 256),
                "transform": cfg.get("transform"),
                "coordinateRotation": cfg.get("coordinateRotation", 0),
                "bounds": cfg.get("bounds"),
                "svgBounds": cfg.get("svgBounds"),
                "boundsBoxZ0": cfg.get("boundsBoxZ0"),
                "svgBoundsBoxZ0": cfg.get("svgBoundsBoxZ0"),
                "author": cfg.get("author"),
                "authorLink": cfg.get("authorLink"),
                "svgPath": cfg.get("svgPath"),
                "localSvgPath": cfg.get("localSvgPath"),
                "svgLayer": cfg.get("svgLayer"),
                "svgViewBox": cfg.get("svgViewBox"),
                "svgGroups": cfg.get("svgGroups"),
                "referenceSvgPath": cfg.get("referenceSvgPath"),
                "tilePath": cfg.get("tilePath"),
                "rasterLayers": raster_meta.get(canonical, []),
                "heightRange": cfg.get("heightRange"),
                "layers": cfg.get("layers", []),
                "labels": cfg.get("labels", []),
                "altMaps": cfg.get("altMaps", []),
            }
        maps_config[norm] = entry

        # Build POIs for canonical maps (and retain extract/lock/transit lookups for all map IDs)
        extracts = []
        for ex in m.get("extracts", []):
            pos = ex.get("position")
            if not pos:
                continue
            ex_name_en = maps_en.get(ex["name"], ex["name"])
            ex_name_ko = maps_ko.get(ex["name"], ex_name_en)
            extracts.append({
                "id": ex.get("id"),
                "rawName": ex.get("name"),
                "nameEn": ex_name_en,
                "nameKo": ex_name_ko,
                "faction": ex.get("faction", "shared"),
                "world": pos,
                "top": ex.get("top"),
                "bottom": ex.get("bottom"),
                "floor": resolve_floor_layers(pos, cfg, ex.get("top"), ex.get("bottom")),
                "projected": project_world_point(pos, cfg),
                "outline": [
                    {"world": p, "projected": project_world_point(p, cfg)}
                    for p in (ex.get("outline") or [])
                ],
                "switches": ex.get("switches", []),
            })

        transits = []
        for tr in m.get("transits", []):
            pos = tr.get("position")
            if not pos:
                continue
            raw_desc = tr.get("description", "")
            tr_en = maps_en.get(raw_desc, raw_desc)
            tr_ko = maps_ko.get(raw_desc, tr_en)
            dest_id = tr.get("map")
            transits.append({
                "id": tr.get("id"),
                "rawDescription": raw_desc,
                "descriptionEn": tr_en,
                "descriptionKo": tr_ko,
                "destinationMapId": dest_id,
                "world": pos,
                "top": tr.get("top"),
                "bottom": tr.get("bottom"),
                "floor": resolve_floor_layers(pos, cfg, tr.get("top"), tr.get("bottom")),
                "projected": project_world_point(pos, cfg),
                "outline": [
                    {"world": p, "projected": project_world_point(p, cfg)}
                    for p in (tr.get("outline") or [])
                ],
            })

        locks = []
        for lk in m.get("locks", []):
            pos = lk.get("position")
            key_id = lk.get("key")
            if not pos or not key_id:
                continue
            item = items_raw.get(key_id, {})
            k_en = items_en.get(item.get("name", ""), key_id)
            k_ko = items_ko.get(item.get("name", ""), k_en)
            ks_en = items_en.get(item.get("shortName", ""), k_en)
            ks_ko = items_ko.get(item.get("shortName", ""), ks_en)
            locks.append({
                "keyId": key_id,
                "keyNameEn": k_en,
                "keyNameKo": k_ko,
                "keyShortNameEn": ks_en,
                "keyShortNameKo": ks_ko,
                "keyIconLink": item.get("iconLink"),
                "lockType": lk.get("lockType"),
                "needsPower": bool(lk.get("needsPower")),
                "world": pos,
                "top": lk.get("top"),
                "bottom": lk.get("bottom"),
                "floor": resolve_floor_layers(pos, cfg, lk.get("top"), lk.get("bottom")),
                "projected": project_world_point(pos, cfg),
            })

        switches = []
        for sw in m.get("switches", []):
            pos = sw.get("position")
            if not pos:
                continue
            switches.append({
                "id": sw.get("id"),
                "nameEn": maps_en.get(sw.get("name", ""), sw.get("name", "")),
                "nameKo": maps_ko.get(sw.get("name", ""), maps_en.get(sw.get("name", ""), "")),
                "world": pos,
                "floor": resolve_floor_layers(pos, cfg),
                "projected": project_world_point(pos, cfg),
            })

        hazards = []
        for hz in m.get("hazards", []):
            pos = hz.get("position")
            if not pos:
                continue
            hazards.append({
                "hazardType": hz.get("hazardType"),
                "nameEn": maps_en.get(hz.get("name", ""), hz.get("name", "")),
                "nameKo": maps_ko.get(hz.get("name", ""), maps_en.get(hz.get("name", ""), "")),
                "world": pos,
                "top": hz.get("top"),
                "bottom": hz.get("bottom"),
                "projected": project_world_point(pos, cfg),
                "outline": [
                    {"world": p, "projected": project_world_point(p, cfg)}
                    for p in (hz.get("outline") or [])
                ],
            })

        bosses = []
        mobs_dict = api_maps_raw.get("mobs", {})
        for b in m.get("bosses", []):
            mob = mobs_dict.get(b.get("id", ""), {})
            bname_key = mob.get("name", b.get("name", ""))
            bosses.append({
                "id": b.get("id"),
                "normalizedName": mob.get("normalizedName", b.get("normalizedName")),
                "nameEn": maps_en.get(bname_key, bname_key),
                "nameKo": maps_ko.get(bname_key, maps_en.get(bname_key, bname_key)),
                "spawnChance": b.get("spawnChance"),
                "spawnLocations": [
                    {
                        "nameEn": maps_en.get(sl.get("name", ""), sl.get("name", "")),
                        "nameKo": maps_ko.get(sl.get("name", ""), maps_en.get(sl.get("name", ""), "")),
                        "chance": sl.get("chance"),
                        "spawnKey": sl.get("spawnKey"),
                    }
                    for sl in (b.get("spawnLocations") or [])
                ],
            })

        maps_poi[norm] = {
            "id": mid,
            "normalizedName": norm,
            "canonicalMapKey": canonical,
            "nameEn": name_en,
            "nameKo": name_ko,
            "extracts": extracts,
            "transits": transits,
            "locks": locks,
            "switches": switches,
            "hazards": hazards,
            "bosses": bosses,
            "spawnCount": len(m.get("spawns", [])),
        }

    return (
        maps_config,
        maps_poi,
        interactive_cfgs,
        {"items": items_raw, "en": items_en, "ko": items_ko},
        {"id_to_norm": map_id_to_norm, "id_to_canonical": map_id_to_canonical},
    )


# ---------------------------------------------------------------------------
# Step 4: Build Quests, Quest Line Graph & Exact Objective Coordinates
# ---------------------------------------------------------------------------

def resolve_item_brief(item_id: str, items_bundle: dict[str, Any]) -> dict[str, Any]:
    item = items_bundle["items"].get(item_id)
    if not item:
        return {"id": item_id, "nameEn": item_id, "nameKo": item_id}
    n_en = items_bundle["en"].get(item["name"], item["name"])
    n_ko = items_bundle["ko"].get(item["name"], n_en)
    s_en = items_bundle["en"].get(item.get("shortName", ""), n_en)
    s_ko = items_bundle["ko"].get(item.get("shortName", ""), s_en)
    return {
        "id": item_id,
        "normalizedName": item.get("normalizedName"),
        "nameEn": n_en,
        "nameKo": n_ko,
        "shortNameEn": s_en,
        "shortNameKo": s_ko,
        "iconLink": item.get("iconLink"),
        "wikiLink": item.get("wikiLink"),
    }


def match_extract_or_transit(
    exit_name: str,
    map_ids: list[str],
    maps_poi: dict[str, Any],
    id_to_norm: dict[str, str],
) -> list[dict[str, Any]]:
    """Match an extract objective's exitName to exact extract/transit coordinates."""
    cleaned = exit_name.strip()
    cleaned_l = cleaned.lower()

    # Special known BSG internal alias mappings
    alias_map = {
        "customs_sniper_exit": ("customs", "ex_customs_pmc_flare"),
        "v-ex_light": ("lighthouse", "V-Ex_light"),
    }

    search_norms = [id_to_norm[mid] for mid in map_ids if mid in id_to_norm]
    if not search_norms and cleaned_l in alias_map:
        search_norms = [alias_map[cleaned_l][0]]

    matches = []
    for norm in search_norms:
        poi = maps_poi.get(norm)
        if not poi:
            continue
        target_alias = alias_map.get(cleaned_l, (None, None))[1]

        for ex in poi.get("extracts", []):
            raw = (ex.get("rawName") or "").strip().lower()
            en_n = (ex.get("nameEn") or "").strip().lower()
            if (
                raw == cleaned_l
                or en_n == cleaned_l
                or (target_alias and raw == target_alias.lower())
            ):
                matches.append(("extract", norm, ex))

        for tr in poi.get("transits", []):
            raw_d = (tr.get("rawDescription") or "").strip().lower()
            if raw_d == f"{cleaned_l}_desc" or raw_d == cleaned_l or cleaned_l in raw_d:
                matches.append(("transit", norm, tr))

    return matches


def build_quests_and_graph(
    maps_config: dict[str, Any],
    maps_poi: dict[str, Any],
    interactive_cfgs: dict[str, dict[str, Any]],
    items_bundle: dict[str, Any],
    map_lookup: dict[str, dict[str, str]],
) -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[str, Any]]:
    print("[4/6] Fetching Traders & Tasks across regular / pvp-season / pve (EN + KO)...")
    traders_raw = fetch_json(f"{JSON_API}/regular/traders")["data"]
    traders_en = fetch_json(f"{JSON_API}/regular/traders_en")["data"]
    traders_ko = fetch_json(f"{JSON_API}/regular/traders_ko")["data"]

    tasks_reg_data = fetch_json(f"{JSON_API}/regular/tasks")["data"]
    tasks_en = fetch_json(f"{JSON_API}/regular/tasks_en")["data"]
    tasks_ko = fetch_json(f"{JSON_API}/regular/tasks_ko")["data"]

    # Check mode availability
    tasks_season_ids = set(fetch_json(f"{JSON_API}/pvp-season/tasks")["data"]["tasks"].keys())
    tasks_pve_ids = set(fetch_json(f"{JSON_API}/pve/tasks")["data"]["tasks"].keys())

    id_to_norm = map_lookup["id_to_norm"]
    id_to_canonical = map_lookup["id_to_canonical"]

    # Build Traders list
    traders_list = []
    traders_by_id: dict[str, dict[str, Any]] = {}
    for tid, tr in traders_raw.items():
        t_obj = {
            "id": tid,
            "normalizedName": tr.get("normalizedName"),
            "nameEn": traders_en.get(tr["name"], tr["name"]),
            "nameKo": traders_ko.get(tr["name"], traders_en.get(tr["name"], tr["name"])),
            "imageLink": tr.get("imageLink"),
            "image4xLink": tr.get("image4xLink"),
        }
        traders_list.append(t_obj)
        traders_by_id[tid] = t_obj

    # Pre-index locks by (canonicalMapKey, keyId) so quests can surface exact locked door positions
    locks_by_map_key: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for norm, poi in maps_poi.items():
        if maps_config[norm]["isVariant"]:
            continue
        for lk in poi.get("locks", []):
            locks_by_map_key.setdefault((norm, lk["keyId"]), []).append(lk)

    quest_items_dict = tasks_reg_data.get("questItems", {})
    raw_tasks = tasks_reg_data["tasks"]

    # Pre-resolve task names for prerequisite/unlock links
    task_name_map = {
        tid: {
            "nameEn": tasks_en.get(t["name"], t["name"]),
            "nameKo": tasks_ko.get(t["name"], tasks_en.get(t["name"], t["name"])),
            "normalizedName": t.get("normalizedName"),
        }
        for tid, t in raw_tasks.items()
    }

    # Build reverse dependency map (unlocks)
    unlocks_map: dict[str, list[dict[str, Any]]] = {tid: [] for tid in raw_tasks}
    for tid, t in raw_tasks.items():
        for req in t.get("taskRequirements", []):
            req_tid = req.get("task")
            if req_tid in unlocks_map:
                unlocks_map[req_tid].append({
                    "taskId": tid,
                    "normalizedName": task_name_map[tid]["normalizedName"],
                    "nameEn": task_name_map[tid]["nameEn"],
                    "nameKo": task_name_map[tid]["nameKo"],
                    "status": req.get("status", []),
                })

    tasks_list: list[dict[str, Any]] = []
    referenced_item_ids: set[str] = set()

    for tid, t in raw_tasks.items():
        name_en = task_name_map[tid]["nameEn"]
        name_ko = task_name_map[tid]["nameKo"]
        trader_id = t.get("trader")
        trader_obj = traders_by_id.get(trader_id, {})

        primary_map_id = t.get("map")
        primary_map_norm = id_to_norm.get(primary_map_id) if primary_map_id else None
        primary_map_canon = id_to_canonical.get(primary_map_id) if primary_map_id else None
        primary_map_cfg = maps_config.get(primary_map_norm) if primary_map_norm else None

        # Prerequisites
        prerequisites = []
        for req in t.get("taskRequirements", []):
            req_tid = req.get("task")
            if req_tid in task_name_map:
                prerequisites.append({
                    "taskId": req_tid,
                    "normalizedName": task_name_map[req_tid]["normalizedName"],
                    "nameEn": task_name_map[req_tid]["nameEn"],
                    "nameKo": task_name_map[req_tid]["nameKo"],
                    "status": req.get("status", []),
                })

        # Trader requirements (LL / standing requirements introduced heavily in EFT 1.0+)
        trader_requirements = []
        for treq in t.get("traderRequirements") or []:
            tr_id_req = treq.get("trader")
            tr_info = traders_by_id.get(tr_id_req, {})
            trader_requirements.append({
                "traderId": tr_id_req,
                "traderNameEn": tr_info.get("nameEn"),
                "traderNameKo": tr_info.get("nameKo"),
                "requirementType": treq.get("requirementType"),
                "compareMethod": treq.get("compareMethod"),
                "value": treq.get("value"),
            })

        # Other requirements (1.0+ trader dialogue / globalVariable gates)
        other_requirements = []
        for oreq in t.get("otherRequirements") or []:
            entry_o: dict[str, Any] = {
                "id": oreq.get("id"),
                "type": oreq.get("type"),
            }
            if oreq.get("traders"):
                entry_o["traders"] = [
                    {
                        "traderId": x,
                        "traderNameEn": traders_by_id.get(x, {}).get("nameEn"),
                        "traderNameKo": traders_by_id.get(x, {}).get("nameKo"),
                    }
                    for x in oreq["traders"]
                ]
            for k in ("variableId", "compareMethod", "value"):
                if oreq.get(k) is not None:
                    entry_o[k] = oreq[k]
            other_requirements.append(entry_o)

        # Needed keys + linked door coordinates on map
        needed_keys = []
        for nk in t.get("neededKeys") or []:
            nk_map_id = nk.get("map")
            nk_norm = id_to_norm.get(nk_map_id) if nk_map_id else None
            nk_canon = id_to_canonical.get(nk_map_id) if nk_map_id else None
            resolved_keys = []
            for kid in nk.get("keys", []):
                kb = resolve_item_brief(kid, items_bundle)
                door_locks = locks_by_map_key.get((nk_canon, kid), []) if nk_canon else []
                kb["lockLocations"] = [
                    {
                        "lockType": dl["lockType"],
                        "needsPower": dl["needsPower"],
                        "world": dl["world"],
                        "floor": dl["floor"],
                        "projected": dl["projected"],
                    }
                    for dl in door_locks
                ]
                resolved_keys.append(kb)
            needed_keys.append({
                "mapId": nk_map_id,
                "mapNormalizedName": nk_norm,
                "canonicalMapKey": nk_canon,
                "keys": resolved_keys,
            })

        # Objectives & unified exact coordinates
        objectives_out = []
        all_canonical_maps: set[str] = set()
        if primary_map_canon:
            all_canonical_maps.add(primary_map_canon)
        task_maps_with_coords: set[str] = set()
        task_coord_count = 0

        for obj in t.get("objectives", []):
            oid = obj.get("id")
            otype = obj.get("type")
            desc_key = obj.get("description", "")
            desc_en = tasks_en.get(desc_key, desc_key)
            desc_ko = tasks_ko.get(desc_key, desc_en)

            obj_maps_resolved = []
            seen_canon_for_obj: set[str] = set()
            for mid in obj.get("maps", []):
                mnorm = id_to_norm.get(mid)
                mcanon = id_to_canonical.get(mid)
                if mcanon:
                    all_canonical_maps.add(mcanon)
                    if mcanon not in seen_canon_for_obj:
                        seen_canon_for_obj.add(mcanon)
                        mcfg = maps_config.get(mcanon)
                        obj_maps_resolved.append({
                            "id": mcfg["id"] if mcfg else mid,
                            "canonicalMapKey": mcanon,
                            "nameEn": mcfg["nameEn"] if mcfg else mcanon,
                            "nameKo": mcfg["nameKo"] if mcfg else mcanon,
                        })

            # Required keys for this objective
            req_keys_groups = []
            for kgroup in obj.get("requiredKeys") or []:
                req_keys_groups.append([resolve_item_brief(kid, items_bundle) for kid in kgroup])

            # Items / Quest Item / Marker Item
            quest_item_obj = None
            if obj.get("questItem") and obj["questItem"] in quest_items_dict:
                qi = quest_items_dict[obj["questItem"]]
                q_en = tasks_en.get(qi["name"], qi["name"])
                q_ko = tasks_ko.get(qi["name"], q_en)
                quest_item_obj = {
                    "id": qi["id"],
                    "nameEn": q_en,
                    "nameKo": q_ko,
                    "shortNameEn": tasks_en.get(qi.get("shortName", ""), q_en),
                    "shortNameKo": tasks_ko.get(qi.get("shortName", ""), q_ko),
                    "iconLink": qi.get("iconLink"),
                    "baseImageLink": qi.get("baseImageLink"),
                }

            marker_item_obj = resolve_item_brief(obj["markerItem"], items_bundle) if obj.get("markerItem") else None
            target_item_ids: list[str] = []
            if obj.get("item"):
                target_item_ids.append(obj["item"])
            for iid in obj.get("items") or []:
                if iid not in target_item_ids:
                    target_item_ids.append(iid)
            referenced_item_ids.update(target_item_ids)

            # Build deduplicated exact coordinates (dedupe variant maps like night-factory & ground-zero-21)
            coordinates: list[dict[str, Any]] = []
            seen_coord_sig: set[tuple[Any, ...]] = set()

            # 1) Zones (visit, mark, plantItem, plantQuestItem, useItem, zone-restricted shoot)
            for z in obj.get("zones") or []:
                z_mid = z.get("map")
                z_canon = id_to_canonical.get(z_mid)
                pos = z.get("position")
                if not z_canon or not pos:
                    continue
                all_canonical_maps.add(z_canon)
                sig = ("zone", z_canon, z.get("id"), round(pos["x"], 1), round(pos["z"], 1))
                if sig in seen_coord_sig:
                    continue
                seen_coord_sig.add(sig)

                cfg = interactive_cfgs.get(z_canon)
                proj = project_world_point(pos, cfg)
                outline_proj = [
                    {"world": p, "projected": project_world_point(p, cfg)}
                    for p in (z.get("outline") or [])
                ]
                coordinates.append({
                    "kind": "zone",
                    "zoneId": z.get("id"),
                    "canonicalMapKey": z_canon,
                    "world": pos,
                    "top": z.get("top"),
                    "bottom": z.get("bottom"),
                    "floor": resolve_floor_layers(pos, cfg, z.get("top"), z.get("bottom")),
                    "projected": proj,
                    "outline": outline_proj,
                })
                task_maps_with_coords.add(z_canon)

            # 2) Possible Locations (findQuestItem exact 3D spawn points!)
            for pl in obj.get("possibleLocations") or []:
                pl_mid = pl.get("map")
                pl_canon = id_to_canonical.get(pl_mid)
                if not pl_canon:
                    continue
                all_canonical_maps.add(pl_canon)
                cfg = interactive_cfgs.get(pl_canon)
                for idx, pos in enumerate(pl.get("positions") or []):
                    sig = ("spawn", pl_canon, round(pos["x"], 1), round(pos["y"], 1), round(pos["z"], 1))
                    if sig in seen_coord_sig:
                        continue
                    seen_coord_sig.add(sig)
                    coordinates.append({
                        "kind": "questItemSpawn",
                        "spawnIndex": idx + 1,
                        "canonicalMapKey": pl_canon,
                        "world": pos,
                        "floor": resolve_floor_layers(pos, cfg),
                        "projected": project_world_point(pos, cfg),
                        "outline": [],
                    })
                    task_maps_with_coords.add(pl_canon)

            # 3) Extract / Transit exact coordinates (when exitName is specified)
            if otype == "extract" and obj.get("exitName"):
                ex_matches = match_extract_or_transit(obj["exitName"], obj.get("maps", []), maps_poi, id_to_norm)
                for kind, mnorm, item_poi in ex_matches:
                    mcanon = maps_config[mnorm]["canonicalMapKey"]
                    pos = item_poi["world"]
                    sig = (kind, mcanon, round(pos["x"], 1), round(pos["z"], 1))
                    if sig in seen_coord_sig:
                        continue
                    seen_coord_sig.add(sig)
                    all_canonical_maps.add(mcanon)
                    coordinates.append({
                        "kind": kind,
                        "labelEn": item_poi.get("nameEn") or item_poi.get("descriptionEn"),
                        "labelKo": item_poi.get("nameKo") or item_poi.get("descriptionKo"),
                        "canonicalMapKey": mcanon,
                        "world": pos,
                        "top": item_poi.get("top"),
                        "bottom": item_poi.get("bottom"),
                        "floor": item_poi.get("floor", ["Ground Level"]),
                        "projected": item_poi.get("projected"),
                        "outline": item_poi.get("outline", []),
                    })
                    task_maps_with_coords.add(mcanon)

            # Special enrichment: "Beneath The Streets" (Locate passage to The Lab on Streets) -> Streets Lab Transit
            if name_en == "Beneath The Streets" and otype == "visit" and not coordinates:
                sot_poi = maps_poi.get("streets-of-tarkov", {})
                for tr in sot_poi.get("transits", []):
                    if "lab" in (tr.get("descriptionEn") or "").lower():
                        all_canonical_maps.add("streets-of-tarkov")
                        coordinates.append({
                            "kind": "transit",
                            "labelEn": tr["descriptionEn"],
                            "labelKo": tr["descriptionKo"],
                            "canonicalMapKey": "streets-of-tarkov",
                            "world": tr["world"],
                            "top": tr.get("top"),
                            "bottom": tr.get("bottom"),
                            "floor": tr["floor"],
                            "projected": tr["projected"],
                            "outline": tr["outline"],
                        })
                        task_maps_with_coords.add("streets-of-tarkov")

            task_coord_count += len(coordinates)

            # Extra conditions (useful for UI info panel)
            extra_conditions: dict[str, Any] = {}
            for k in ("count", "foundInRaid", "distance", "bodyParts", "shotType", "timeFromHour",
                      "timeUntilHour", "targetNames", "exitName", "exitStatus", "dogTagLevel"):
                if obj.get(k) is not None and obj.get(k) != []:
                    extra_conditions[k] = obj[k]

            objectives_out.append({
                "id": oid,
                "type": otype,
                "descriptionEn": desc_en,
                "descriptionKo": desc_ko,
                "optional": bool(obj.get("optional")),
                "maps": obj_maps_resolved,
                "questItem": quest_item_obj,
                "markerItem": marker_item_obj,
                "itemIds": target_item_ids,
                "requiredKeys": req_keys_groups,
                "conditions": extra_conditions,
                "coordinates": coordinates,
            })

        # Rewards summary
        finish_rewards = t.get("finishRewards") or {}
        rewards_summary = {
            "experience": t.get("experience", 0),
            "traderStanding": [
                {
                    "traderId": rs.get("trader"),
                    "traderNameEn": traders_by_id.get(rs.get("trader"), {}).get("nameEn"),
                    "traderNameKo": traders_by_id.get(rs.get("trader"), {}).get("nameKo"),
                    "standing": rs.get("standing"),
                }
                for rs in (finish_rewards.get("traderStanding") or [])
            ],
            "items": [
                {
                    "item": resolve_item_brief(ri["item"], items_bundle),
                    "count": ri.get("count", 1),
                }
                for ri in (finish_rewards.get("items") or [])
                if ri.get("item")
            ],
        }

        tasks_list.append({
            "id": tid,
            "normalizedName": t.get("normalizedName"),
            "nameEn": name_en,
            "nameKo": name_ko,
            "traderId": trader_id,
            "traderNameEn": trader_obj.get("nameEn"),
            "traderNameKo": trader_obj.get("nameKo"),
            "primaryMap": {
                "id": primary_map_id,
                "canonicalMapKey": primary_map_canon,
                "nameEn": primary_map_cfg["nameEn"] if primary_map_cfg else None,
                "nameKo": primary_map_cfg["nameKo"] if primary_map_cfg else None,
            } if primary_map_id else None,
            "maps": sorted(all_canonical_maps),
            "mapsWithCoordinates": sorted(task_maps_with_coords),
            "hasExactCoordinates": task_coord_count > 0,
            "coordinateCount": task_coord_count,
            "minPlayerLevel": t.get("minPlayerLevel", 0),
            "kappaRequired": bool(t.get("kappaRequired")),
            "lightkeeperRequired": bool(t.get("lightkeeperRequired")),
            "factionName": t.get("factionName", "Any"),
            "restartable": bool(t.get("restartable")),
            "wikiLink": t.get("wikiLink"),
            "taskImageLink": t.get("taskImageLink"),
            "availability": {
                "regular": True,
                "pvpSeason": tid in tasks_season_ids,
                "pve": tid in tasks_pve_ids,
            },
            "prerequisites": prerequisites,
            "unlocks": unlocks_map.get(tid, []),
            "traderRequirements": trader_requirements,
            "otherRequirements": other_requirements,
            "neededKeys": needed_keys,
            "objectives": objectives_out,
            "rewards": rewards_summary,
        })

    # Sort tasks cleanly by trader, minPlayerLevel, nameEn
    tasks_list.sort(key=lambda x: (x["traderNameEn"] or "", x["minPlayerLevel"], x["nameEn"]))

    # Build Quest Line DAG (depth from root, edges, chains by trader)
    by_id = {t["id"]: t for t in tasks_list}
    depth_cache: dict[str, int] = {}

    def calc_depth(tid: str, visiting: set[str]) -> int:
        if tid in depth_cache:
            return depth_cache[tid]
        if tid in visiting:
            return 0
        visiting.add(tid)
        prereqs = [p["taskId"] for p in by_id[tid]["prerequisites"] if p["taskId"] in by_id]
        d = 0 if not prereqs else 1 + max(calc_depth(pid, visiting) for pid in prereqs)
        visiting.remove(tid)
        depth_cache[tid] = d
        return d

    for tid in by_id:
        calc_depth(tid, set())

    edges = []
    nodes = []
    chains_by_trader: dict[str, list[str]] = {}
    for t in tasks_list:
        tid = t["id"]
        nodes.append({
            "id": tid,
            "normalizedName": t["normalizedName"],
            "nameEn": t["nameEn"],
            "nameKo": t["nameKo"],
            "traderId": t["traderId"],
            "traderNameEn": t["traderNameEn"],
            "traderNameKo": t["traderNameKo"],
            "minPlayerLevel": t["minPlayerLevel"],
            "depth": depth_cache[tid],
            "kappaRequired": t["kappaRequired"],
            "lightkeeperRequired": t["lightkeeperRequired"],
            "maps": t["maps"],
            "mapsWithCoordinates": t["mapsWithCoordinates"],
            "hasExactCoordinates": t["hasExactCoordinates"],
        })
        chains_by_trader.setdefault(t["traderNameEn"] or "Unknown", []).append(tid)
        for p in t["prerequisites"]:
            edges.append({
                "from": p["taskId"],
                "to": tid,
                "status": p["status"],
            })

    # Sort each trader's chain by (depth, minPlayerLevel, nameEn)
    for tr_name, tids in chains_by_trader.items():
        tids.sort(key=lambda tid: (depth_cache[tid], by_id[tid]["minPlayerLevel"], by_id[tid]["nameEn"]))

    quest_graph = {
        "nodeCount": len(nodes),
        "edgeCount": len(edges),
        "maxChainDepth": max(depth_cache.values()) if depth_cache else 0,
        "kappaTaskIds": [t["id"] for t in tasks_list if t["kappaRequired"]],
        "lightkeeperTaskIds": [t["id"] for t in tasks_list if t["lightkeeperRequired"]],
        "rootTaskIds": [t["id"] for t in tasks_list if not t["prerequisites"]],
        "nodes": nodes,
        "edges": edges,
        "chainsByTrader": chains_by_trader,
    }

    items_lookup = {
        iid: resolve_item_brief(iid, items_bundle)
        for iid in sorted(referenced_item_ids)
    }

    return traders_list, tasks_list, quest_graph, items_lookup


# ---------------------------------------------------------------------------
# Step 5: Collect EFT 1.0+ Story Chapters from Official EFT Wiki API
# ---------------------------------------------------------------------------

MAP_MENTION_PATTERNS = {
    "ground-zero": re.compile(r"\bGround Zero\b", re.I),
    "streets-of-tarkov": re.compile(r"\bStreets of Tarkov\b", re.I),
    "interchange": re.compile(r"\bInterchange\b", re.I),
    "customs": re.compile(r"\bCustoms\b", re.I),
    "factory": re.compile(r"\bFactory\b", re.I),
    "woods": re.compile(r"\bWoods\b", re.I),
    "shoreline": re.compile(r"\bShoreline\b", re.I),
    "lighthouse": re.compile(r"\bLighthouse\b", re.I),
    "reserve": re.compile(r"\bReserve\b", re.I),
    "the-lab": re.compile(r"\bThe Lab\b", re.I),
    "the-labyrinth": re.compile(r"\bThe Labyrinth\b", re.I),
    "terminal": re.compile(r"\bTerminal\b", re.I),
    "icebreaker": re.compile(r"\bIcebreaker\b", re.I),
}


def strip_wikitext(text: str) -> str:
    text = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]+)\]\]", r"\1", text)
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"'{2,}", "", text)
    text = re.sub(r"\{\{[^}]+\}\}", "", text)
    return re.sub(r"\s+", " ", text).strip()


def extract_wiki_section(wikitext: str, section_name: str) -> str:
    m = re.search(rf"==\s*{re.escape(section_name)}\s*==\s*(.*?)(?:\n==[^=]|\Z)", wikitext, re.S | re.I)
    return m.group(1).strip() if m else ""


def collect_story_chapters() -> list[dict[str, Any]]:
    print("[5/6] Fetching 10 EFT 1.0+ Story Chapters from official EFT Wiki API...")
    titles_param = "|".join(STORY_CHAPTER_TITLES)
    url = (
        f"{WIKI_API}?action=query&titles={urllib.parse.quote(titles_param)}"
        "&prop=revisions&rvprop=content&rvslots=main&format=json"
    )
    data = fetch_json(url)
    pages = data.get("query", {}).get("pages", {})
    by_title = {}
    for p in pages.values():
        if "revisions" in p:
            by_title[p["title"]] = p["revisions"][0]["slots"]["main"]["*"]

    chapters = []
    for order, title in enumerate(STORY_CHAPTER_TITLES, start=1):
        wikitext = by_title.get(title, "")
        req_raw = extract_wiki_section(wikitext, "Requirements")
        desc_raw = extract_wiki_section(wikitext, "Description")
        obj_raw = extract_wiki_section(wikitext, "Objectives")

        objectives = []
        current_branch = None
        for line in obj_raw.splitlines():
            s = line.strip()
            if not s or s == "<hr/>":
                continue
            if s.startswith("'''") and not s.startswith("*"):
                current_branch = strip_wikitext(s)
                continue
            if s.startswith("*"):
                cleaned = strip_wikitext(s.lstrip("*").strip())
                if cleaned:
                    mentioned_maps = [mk for mk, pat in MAP_MENTION_PATTERNS.items() if pat.search(cleaned)]
                    objectives.append({
                        "textEn": cleaned,
                        "branch": current_branch,
                        "optional": cleaned.lower().startswith("(optional)"),
                        "mentionedMaps": mentioned_maps,
                    })

        all_maps = sorted({
            mk for mk, pat in MAP_MENTION_PATTERNS.items()
            if pat.search(wikitext)
        })

        display_en = title.replace(" (story chapter)", "")
        slug = re.sub(r"[^a-z0-9]+", "-", display_en.lower()).strip("-")
        chapters.append({
            "id": f"story-{slug}",
            "order": order,
            "nameEn": display_en,
            "nameKo": STORY_CHAPTER_KO.get(title, display_en),
            "wikiTitle": title,
            "wikiLink": f"https://escapefromtarkov.fandom.com/wiki/{urllib.parse.quote(title.replace(' ', '_'))}",
            "requirementsEn": strip_wikitext(req_raw),
            "descriptionEn": strip_wikitext(desc_raw),
            "maps": all_maps,
            "objectiveCount": len(objectives),
            "objectives": objectives,
            "coordinateStatus": "wiki_guide_only",
            "note": "EFT 1.0+ Story Chapters are not exposed in BSG/tarkov.dev standard trader task zones yet; objectives and map links are sourced from the official EFT Wiki.",
        })
        print(f"    Chapter {order:2d}: {display_en:24s} ({len(objectives):2d} objectives, maps={all_maps})")

    return chapters


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------

def main() -> None:
    reuse_raster = "--reuse-raster" in sys.argv
    QUESTS_DIR.mkdir(parents=True, exist_ok=True)
    collected_at = dt.datetime.now(dt.timezone.utc).isoformat()

    svg_meta = collect_svg_maps()
    maps_config, maps_poi, interactive_cfgs, items_bundle, map_lookup = build_maps_data(
        svg_meta, reuse_existing_raster=reuse_raster
    )
    traders_list, tasks_list, quest_graph, items_lookup = build_quests_and_graph(
        maps_config, maps_poi, interactive_cfgs, items_bundle, map_lookup
    )
    story_chapters = collect_story_chapters()

    # Fetch current season metadata
    season_info = None
    try:
        s_raw = fetch_json(f"{JSON_API}/pvp-season/season")["data"]
        s_en = fetch_json(f"{JSON_API}/pvp-season/season_en")["data"]
        s_ko = fetch_json(f"{JSON_API}/pvp-season/season_ko")["data"]
        season_info = {
            "id": s_raw.get("id"),
            "nameEn": s_en.get(s_raw.get("name", ""), s_raw.get("name")),
            "nameKo": s_ko.get(s_raw.get("name", ""), s_en.get(s_raw.get("name", ""), "")),
            "start": s_raw.get("start"),
            "end": s_raw.get("end"),
        }
    except Exception:
        pass

    print("[6/6] Writing normalized JSON datasets...")
    (DATA_DIR / "maps" / "maps_config.json").write_text(
        json.dumps(maps_config, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (DATA_DIR / "maps" / "maps_poi.json").write_text(
        json.dumps(maps_poi, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (QUESTS_DIR / "traders.json").write_text(
        json.dumps(traders_list, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (QUESTS_DIR / "tasks.json").write_text(
        json.dumps(tasks_list, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (QUESTS_DIR / "items_lookup.json").write_text(
        json.dumps(items_lookup, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (QUESTS_DIR / "quest_graph.json").write_text(
        json.dumps(quest_graph, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    (QUESTS_DIR / "story_chapters.json").write_text(
        json.dumps(story_chapters, ensure_ascii=False, indent=2), encoding="utf-8"
    )

    canonical_maps = [m for m in maps_config.values() if not m["isVariant"]]
    tasks_with_coords = sum(1 for t in tasks_list if t["hasExactCoordinates"])
    total_coords = sum(t["coordinateCount"] for t in tasks_list)

    manifest = {
        "collectedAtUtc": collected_at,
        "season": season_info,
        "sources": {
            "tarkovDevJsonApi": "https://json.tarkov.dev/",
            "tarkovDevCalibration": TARKOV_DEV_MAPS_JSON,
            "tarkovDevSvgMaps": "https://github.com/the-hideout/tarkov-dev-svg-maps (CC BY-NC-SA 4.0)",
            "tarkovDevTiles": "https://assets.tarkov.dev/maps/",
            "eftWiki": "https://escapefromtarkov.fandom.com/wiki/Story_chapters",
        },
        "licenses": {
            "svgMaps": "CC BY-NC-SA 4.0 (Non-commercial, attribution required, anti-cheat restriction clause applies)",
            "tarkovDevData": "Community open data (attribution to tarkov.dev / The Hideout)",
            "eftWiki": "CC BY-NC-SA 3.0",
        },
        "summary": {
            "totalMapEntries": len(maps_config),
            "canonicalInteractiveMaps": len(canonical_maps),
            "svgMapFiles": len(svg_meta),
            "stitchedRasterFiles": sum(
                len((m.get("calibration") or {}).get("rasterLayers", []))
                for m in canonical_maps
            ),
            "traders": len(traders_list),
            "traderTasks": len(tasks_list),
            "tasksWithExactCoordinates": tasks_with_coords,
            "totalQuestCoordinateMarkers": total_coords,
            "questGraphEdges": quest_graph["edgeCount"],
            "kappaTasks": len(quest_graph["kappaTaskIds"]),
            "lightkeeperTasks": len(quest_graph["lightkeeperTaskIds"]),
            "storyChapters": len(story_chapters),
            "storyChapterObjectives": sum(c["objectiveCount"] for c in story_chapters),
        },
    }
    (DATA_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    print("\n=== COLLECTION COMPLETE ===")
    print(json.dumps(manifest["summary"], indent=2))


if __name__ == "__main__":
    main()
